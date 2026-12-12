import { execFile, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { createServer } from "node:net"
import { setTimeout as wait } from "node:timers/promises"
import { promisify } from "node:util"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createProductsWorkflow,
  createPromotionsWorkflow,
  createRegionsWorkflow,
  createServiceZonesWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"

import { SEP_MAX_AMOUNT_RIAL, SEP_MIN_AMOUNT_RIAL } from "../../src/modules/payment-sep/amount-policy"
import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import { WALLET_TOP_UP_MODULE } from "../../src/modules/wallet-top-up"
import type WalletTopUpService from "../../src/modules/wallet-top-up/service"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(240_000)

const execFileAsync = promisify(execFile)
const storefrontBrowser = process.env.SEP_STOREFRONT_PLAYWRIGHT_MODULE
const describeBrowser = storefrontBrowser ? describe : describe.skip

const formatToman = (rialAmount: number) =>
  `${new Intl.NumberFormat("fa-IR").format(rialAmount / 10)} تومان`

describeBrowser("SEP amount limits real-browser Storefront verification", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let regionId: string
  let countryCode: string
  let salesChannelId: string
  let publishableKey: string
  let adminToken: string
  let storefrontOrigin: string
  let storefrontProc: ReturnType<typeof spawn> | undefined
  let oldStorefrontOrigin: string | undefined
  let browser: any

  const assertRtlAndLayout = async (
    page: any,
    viewport: { width: number; height: number },
    targets: Array<{ name: string; locator: any }>,
  ) => {
    const doc = await page.evaluate(() => ({
      docDir: document.documentElement.dir || getComputedStyle(document.documentElement).direction,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    }))
    expect(doc.docDir).toBe("rtl")
    expect(doc.overflow).toBe(false)

    for (const target of targets) {
      const el = target.locator.first()
      await el.waitFor({ state: "visible", timeout: 15_000 })
      await el.scrollIntoViewIfNeeded()
      const box = await el.boundingBox()
      const direction = await el.evaluate((node: HTMLElement) => getComputedStyle(node).direction)
      if (!box) {
        const diag = await el.evaluate((node: HTMLElement) => ({
          tag: node.tagName,
          display: getComputedStyle(node).display,
          visibility: getComputedStyle(node).visibility,
          rect: node.getBoundingClientRect().toJSON(),
        }))
        throw new Error(`Null boundingBox for ${target.name} at ${viewport.width}x${viewport.height}: ${JSON.stringify(diag)}`)
      }
      expect(direction).toBe("rtl")
      expect(box.width).toBeGreaterThan(20)
      expect(box.height).toBeGreaterThan(16)
      expect(box.x).toBeGreaterThanOrEqual(-1)
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1)
    }
  }

  beforeAll(async () => {
    app = await startSepTestApp()
    const { container } = app
    const suffix = randomUUID()
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: { regions: [{ name: `SEP Limits Browser ${suffix}`, currency_code: "irr" }] },
    })
    regionId = region.id

    const regions = container.resolve(Modules.REGION)
    const existingRegions = await regions.listRegions({}, { relations: ["countries"] })
    const assigned = new Set(existingRegions.flatMap((entry) => entry.countries?.map(({ iso_2 }) => iso_2) ?? []))
    const country = (await regions.listCountries()).find(({ iso_2 }) => !assigned.has(iso_2))
    if (!country) throw new Error("No unassigned country for isolated browser fixture")
    countryCode = country.iso_2

    await updateRegionsWorkflow(container).run({
      input: {
        selector: { id: regionId },
        update: { payment_providers: [SEP_PROVIDER_ID], countries: [countryCode] },
      },
    })

    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({ name: `SEP Limits Browser ${suffix}` })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: `SEP Limits Browser ${suffix}`, type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token

    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `SEP Limits Browser loc ${suffix}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: [salesChannelId] } })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `SEP Limits Browser profile ${suffix}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `SEP Limits Browser set ${suffix}`,
      type: "shipping",
    })
    const link = container.resolve(ContainerRegistrationKeys.LINK)
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
    })
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: { fulfillment_set_id: fulfillmentSet.id },
    })
    const { result: [zone] } = await createServiceZonesWorkflow(container).run({
      input: {
        data: [{
          name: `SEP Limits Browser zone ${suffix}`,
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [
            { type: "country", country_code: "ir" },
            { type: "country", country_code: countryCode },
          ],
        }],
      },
    })
    await createShippingOptionsWorkflow(container).run({
      input: [{
        name: "ارسال رایگان",
        price_type: "flat",
        service_zone_id: zone.id,
        shipping_profile_id: profile.id,
        provider_id: "manual_manual",
        type: { label: "Free", description: "Free", code: `free-sep-limits-${suffix}` },
        prices: [{ region_id: regionId, amount: 0 }],
        rules: [],
      }],
    })

    const admin = await container.resolve(Modules.USER).createUsers({ email: `sep-limits-browser-admin-${suffix}@example.test` })
    adminToken = generateJwtToken(
      { actor_id: admin.id, actor_type: "user", auth_identity_id: `admin-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "30m" },
    )

    const probe = createServer()
    await new Promise<void>((resolve, reject) => {
      probe.once("error", reject)
      probe.listen(0, "127.0.0.1", resolve)
    })
    const address = probe.address()
    if (!address || typeof address === "string") throw new Error("No ephemeral port")
    await new Promise<void>((resolve) => probe.close(() => resolve()))

    storefrontOrigin = `http://127.0.0.1:${address.port}`
    oldStorefrontOrigin = process.env.STOREFRONT_PUBLIC_ORIGIN
    process.env.STOREFRONT_PUBLIC_ORIGIN = storefrontOrigin

    storefrontProc = spawn(
      "pnpm",
      ["--dir", "../storefront", "exec", "next", "dev", "-p", String(address.port), "-H", "127.0.0.1"],
      {
        detached: true,
        stdio: "ignore",
        env: {
          ...process.env,
          NODE_ENV: "development",
          MEDUSA_INTERNAL_URL: app.baseUrl,
          STRAPI_INTERNAL_URL: app.baseUrl,
          STRAPI_API_TOKEN: "",
          NEXT_PUBLIC_BASE_URL: storefrontOrigin,
          NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: publishableKey,
        },
      },
    )

    for (let attempt = 0; ; attempt++) {
      if (storefrontProc.exitCode !== null || attempt > 90) {
        throw new Error("Fixture Storefront did not start in time")
      }
      try {
        const res = await fetch(`${storefrontOrigin}/cart`, { signal: AbortSignal.timeout(2_000) })
        if (res.ok) break
      } catch {
        await wait(250)
      }
    }

    const { chromium } = require(storefrontBrowser!)
    browser = await chromium.launch({ channel: "chrome" })
  })

  afterAll(async () => {
    try {
      await browser?.close()
    } finally {
      if (oldStorefrontOrigin === undefined) delete process.env.STOREFRONT_PUBLIC_ORIGIN
      else process.env.STOREFRONT_PUBLIC_ORIGIN = oldStorefrontOrigin
      if (storefrontProc?.pid) {
        try {
          process.kill(-storefrontProc.pid, "SIGTERM")
        } catch {
          // Process already exited.
        }
        await execFileAsync("pkill", ["-P", String(storefrontProc.pid)]).catch(() => undefined)
      }
      await app?.shutdown()
    }
  })

  const storePost = (apiPath: string, body: unknown, token?: string) =>
    fetch(`${app.baseUrl}${apiPath}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": publishableKey,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    })

  const adminPost = (apiPath: string, body: unknown) =>
    fetch(`${app.baseUrl}${apiPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify(body),
    })

  const setVariantPrice = async (productId: string, variantId: string, irrAmount: number) => {
    const resp = await adminPost(`/admin/products/${productId}/variants/${variantId}`, {
      prices: [{ amount: irrAmount, currency_code: "irr" }],
    })
    expect(resp.status).toBe(200)
  }

  const createVariant = async (irrAmount: number, titleSuffix: string) => {
    const suffix = randomUUID()
    const { result: [product] } = await createProductsWorkflow(app.container).run({
      input: {
        products: [{
          title: `کالای محدوده ${titleSuffix} ${suffix.slice(0, 6)}`,
          status: "published",
          sales_channels: [{ id: salesChannelId }],
          options: [{ title: "نوع", values: ["عادی"] }],
          variants: [{
            title: "عادی",
            sku: `sep-limits-browser-${suffix}`,
            manage_inventory: false,
            options: { نوع: "عادی" },
            prices: [{ amount: irrAmount, currency_code: "irr" }],
          }],
        }],
      },
    })
    return { productId: product.id, variantId: product.variants[0].id }
  }

  const createCustomerWithCart = async (
    items: Array<{ variantId: string; quantity: number }>,
    walletBalance = 0,
  ) => {
    const suffix = randomUUID()
    const email = `sep-limits-browser-${suffix}@example.test`
    const customer = await app.container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
    await app.container.resolve(Modules.CUSTOMER).createCustomerAddresses({
      customer_id: customer.id,
      first_name: "خریدار",
      last_name: "تستی",
      city: "تهران",
      province: "تهران",
      address_1: "خیابان ولیعصر، پلاک ۱",
      country_code: countryCode,
      postal_code: "1234567890",
      phone: "09120000000",
      is_default_shipping: true,
    })
    const token = generateJwtToken(
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `sep-limits-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "20m" },
    )
    const storeCredit = app.container.resolve<IStoreCreditModuleService>("store_credit")
    const wallet = await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
    if (walletBalance > 0) {
      await storeCredit.creditAccounts([{
        account_id: wallet.id,
        reference: "test_fixture",
        reference_id: suffix,
        amount: walletBalance,
      }])
    }

    const cartResp = await storePost("/store/carts", {
      region_id: regionId,
      sales_channel_id: salesChannelId,
      email,
    }, token)
    expect(cartResp.status).toBe(200)
    const cart = (await cartResp.json()).cart
    for (const entry of items) {
      const addResp = await storePost(`/store/carts/${cart.id}/line-items`, {
        variant_id: entry.variantId,
        quantity: entry.quantity,
      }, token)
      expect(addResp.status).toBe(200)
    }

    return { customerId: customer.id, email, token, wallet, storeCredit, cartId: cart.id as string }
  }

  const openAuthenticatedContext = async (token: string, cartId?: string) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    await context.route("**/*", (route: any) => {
      const reqOrigin = new URL(route.request().url()).origin
      if (reqOrigin === storefrontOrigin || reqOrigin === app.baseUrl) {
        return route.continue()
      }
      return route.abort()
    })
    await context.addCookies([
      { name: "_medusa_jwt", value: token, url: storefrontOrigin },
      ...(cartId ? [{ name: "_medusa_cart_id", value: cartId, url: storefrontOrigin }] : []),
    ])
    const page = await context.newPage()
    return { context, page }
  }

  const ordersFor = async (cartId: string) => {
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } })
    return data
  }

  const enterReviewStep = async (page: any) => {
    await page.goto(`${storefrontOrigin}/account/checkout`, { waitUntil: "domcontentloaded" })
    const continueBtn = page.getByRole("button", { name: "ادامه به بازبینی سفارش" })
    await continueBtn.waitFor({ timeout: 20_000 })
    await continueBtn.click()
    await page.getByRole("button", { name: "پرداخت و ثبت سفارش" }).waitFor({ timeout: 20_000 })
  }

  it("Direct checkout: enforces SEP boundaries, unavailable bounds/quote states, RTL desktop/mobile, and keyboard interaction", async () => {
    const { productId, variantId } = await createVariant(9_990, "مرزی")
    const { token, cartId } = await createCustomerWithCart([{ variantId, quantity: 1 }])
    const { context, page } = await openAuthenticatedContext(token, cartId)

    try {
      // 1) Unavailable provider bounds -> SEP disabled with Persian reason, Pay disabled
      await page.route("**/store/payment-providers*", async (route: any) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            payment_providers: [{ id: SEP_PROVIDER_ID, is_enabled: true }],
            count: 1,
            offset: 0,
            limit: 20,
          }),
        })
      })
      await enterReviewStep(page)
      const sepBtn = page.getByRole("button", { name: /پرداخت با درگاه/ })
      const payBtn = page.getByRole("button", { name: "پرداخت و ثبت سفارش" })
      await sepBtn.waitFor({ timeout: 15_000 })
      await page.getByText("محدوده مجاز مبلغ درگاه سپ در حال حاضر در دسترس نیست.").waitFor()
      expect(await sepBtn.isDisabled()).toBe(true)
      expect(await sepBtn.getAttribute("aria-pressed")).toBe("false")
      expect(await payBtn.isDisabled()).toBe(true)

      await page.unroute("**/store/payment-providers*")

      // 2) Unavailable quote (refresh-pricing failure) -> SEP disabled with quote-unavailable reason, Pay disabled
      await page.route("**/store/carts/*/refresh-pricing*", async (route: any) => {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ message: "refresh failed" }),
        })
      })
      await enterReviewStep(page)
      await page.getByText("تا زمان مشخص شدن مبلغ نهایی سفارش، پرداخت با درگاه سپ غیرفعال است.").waitFor({ timeout: 15_000 })
      expect(await sepBtn.isDisabled()).toBe(true)
      expect(await payBtn.isDisabled()).toBe(true)

      await page.unroute("**/store/carts/*/refresh-pricing*")

      // 3) Below min nearest representable Toman (999 Toman = 9,990 Rial) -> SEP disabled, Toman limits visible, Pay disabled
      await enterReviewStep(page)
      await page.getByText(/مبلغ سفارش کمتر از حداقل مجاز درگاه سپ است/).waitFor({ timeout: 15_000 })
      await sepBtn.getByText(formatToman(SEP_MIN_AMOUNT_RIAL)).waitFor()
      await sepBtn.getByText(formatToman(SEP_MAX_AMOUNT_RIAL)).waitFor()
      expect(await sepBtn.isDisabled()).toBe(true)
      expect(await sepBtn.getAttribute("aria-pressed")).toBe("false")
      expect(await payBtn.isDisabled()).toBe(true)

      await assertRtlAndLayout(page, { width: 1280, height: 900 }, [
        { name: "sep-option", locator: sepBtn },
        { name: "pay-button", locator: payBtn },
      ])
      await page.setViewportSize({ width: 390, height: 844 })
      await assertRtlAndLayout(page, { width: 390, height: 844 }, [
        { name: "sep-option", locator: sepBtn },
        { name: "pay-button", locator: payBtn },
      ])
      await page.setViewportSize({ width: 1280, height: 900 })

      // 4) Exact minimum (1,000 Toman = 10,000 Rial) -> SEP enabled, selected by default, keyboard focusable
      await setVariantPrice(productId, variantId, SEP_MIN_AMOUNT_RIAL)
      await enterReviewStep(page)
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((el) =>
            el.textContent?.includes("پرداخت و ثبت سفارش"),
          ) as HTMLButtonElement | undefined
          return Boolean(btn && !btn.disabled)
        },
        undefined,
        { timeout: 15_000 },
      )
      expect(await sepBtn.isDisabled()).toBe(false)
      expect(await sepBtn.getAttribute("aria-pressed")).toBe("true")
      await sepBtn.focus()
      await page.keyboard.press("Enter")
      expect(await sepBtn.getAttribute("aria-pressed")).toBe("true")

      // 5) Exact maximum (100,000,000 Toman = 1,000,000,000 Rial) -> SEP enabled & selected
      await setVariantPrice(productId, variantId, SEP_MAX_AMOUNT_RIAL)
      await enterReviewStep(page)
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((el) =>
            el.textContent?.includes("پرداخت و ثبت سفارش"),
          ) as HTMLButtonElement | undefined
          return Boolean(btn && !btn.disabled)
        },
        undefined,
        { timeout: 15_000 },
      )
      expect(await sepBtn.isDisabled()).toBe(false)
      expect(await sepBtn.getAttribute("aria-pressed")).toBe("true")

      // 6) Nearest representable Toman above max (100,000,001 Toman = 1,000,000,010 Rial) -> SEP disabled with reason
      await setVariantPrice(productId, variantId, SEP_MAX_AMOUNT_RIAL + 10)
      await enterReviewStep(page)
      await page.getByText(/مبلغ سفارش بیشتر از حداکثر مجاز درگاه سپ است/).waitFor({ timeout: 15_000 })
      expect(await sepBtn.isDisabled()).toBe(true)
      expect(await sepBtn.getAttribute("aria-pressed")).toBe("false")
      expect(await payBtn.isDisabled()).toBe(true)
    } finally {
      await context.close()
    }
  })

  it("Direct checkout: clears selected SEP when discount pushes quote below minimum and allows full wallet payment above SEP max", async () => {
    // Part A: Select SEP at 10,500 Rial, then apply 1,000 Rial promotion so quote crosses below 10,000 Rial
    const item = await createVariant(10_500, "تخفیف")
    const { token, cartId } = await createCustomerWithCart([{ variantId: item.variantId, quantity: 1 }])
    const promoCode = `BROWSER_DISC_${randomUUID().slice(0, 8).toUpperCase()}`
    await createPromotionsWorkflow(app.container).run({
      input: {
        promotionsData: [{
          code: promoCode,
          type: "standard",
          status: "active",
          is_automatic: false,
          application_method: {
            type: "fixed",
            target_type: "items",
            allocation: "across",
            value: 1_000,
            currency_code: "irr",
          },
        }],
      },
    })

    const admissions = checkoutAdmissions(app.container)
    const { context, page } = await openAuthenticatedContext(token, cartId)
    try {
      await enterReviewStep(page)
      const sepBtn = page.getByRole("button", { name: /پرداخت با درگاه/ })
      const payBtn = page.getByRole("button", { name: "پرداخت و ثبت سفارش" })
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((el) =>
            el.textContent?.includes("پرداخت و ثبت سفارش"),
          ) as HTMLButtonElement | undefined
          return Boolean(btn && !btn.disabled)
        },
        undefined,
        { timeout: 15_000 },
      )
      await sepBtn.click()
      expect(await sepBtn.getAttribute("aria-pressed")).toBe("true")

      // Apply discount in background so repricing on Pay drops total to 9,500 Rial (< 10,000 Rial min)
      const promoResp = await storePost(`/store/carts/${cartId}/promotions`, { promo_codes: [promoCode] }, token)
      expect(promoResp.status).toBe(200)

      await payBtn.click()
      await page.getByText(/مبلغ سفارش کمتر از حداقل مجاز درگاه سپ است/).waitFor({ timeout: 20_000 })
      expect(await sepBtn.isDisabled()).toBe(true)
      expect(await sepBtn.getAttribute("aria-pressed")).toBe("false")
      expect(await payBtn.isDisabled()).toBe(true)
      expect(new URL(page.url()).pathname).toBe("/account/checkout")
      expect(await admissions.listCheckoutAdmissions({ cart_id: cartId })).toHaveLength(0)
    } finally {
      await context.close()
    }

    // Part B: Cart above SEP maximum (1,000,000,010 Rial) with sufficient wallet balance completes via wallet
    const aboveMaxAmount = SEP_MAX_AMOUNT_RIAL + 10
    const aboveMaxItem = await createVariant(aboveMaxAmount, "کیف‌پول")
    const walletCustomer = await createCustomerWithCart([{ variantId: aboveMaxItem.variantId, quantity: 1 }], aboveMaxAmount)
    const walletCtx = await openAuthenticatedContext(walletCustomer.token, walletCustomer.cartId)
    try {
      await enterReviewStep(walletCtx.page)
      const sepBtn = walletCtx.page.getByRole("button", { name: /پرداخت با درگاه/ })
      const walletBtn = walletCtx.page.getByRole("button", { name: /پرداخت با کیف پول/ })
      const payBtn = walletCtx.page.getByRole("button", { name: "پرداخت و ثبت سفارش" })

      await walletCtx.page.getByText(/مبلغ سفارش بیشتر از حداکثر مجاز درگاه سپ است/).waitFor({ timeout: 15_000 })
      expect(await sepBtn.isDisabled()).toBe(true)
      expect(await walletBtn.isDisabled()).toBe(false)
      expect(await walletBtn.getAttribute("aria-pressed")).toBe("true")
      expect(await payBtn.isDisabled()).toBe(false)

      await payBtn.focus()
      await walletCtx.page.keyboard.press("Enter")
      await walletCtx.page.waitForURL(/\/payment-result\?wallet_success=1&order_id=/, { timeout: 20_000 })
      expect(await ordersFor(walletCustomer.cartId)).toHaveLength(1)
      const stats = await walletCustomer.storeCredit.retrieveAccountStats({ account_id: walletCustomer.wallet.id })
      expect(Number(stats.balance)).toBe(0)
    } finally {
      await walletCtx.context.close()
    }
  })

  it("Wallet top-up: shows Toman range, disables invalid amounts without API requests, and submits valid boundary via keyboard on desktop & mobile", async () => {
    const { variantId } = await createVariant(20_000, "شارژ")
    const { customerId, token } = await createCustomerWithCart([{ variantId, quantity: 1 }])
    const { context, page } = await openAuthenticatedContext(token)
    const topUps = app.container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)

    const walletActionPosts: string[] = []

    try {
      await page.goto(`${storefrontOrigin}/account/wallet`, { waitUntil: "domcontentloaded" })
      const amountInput = page.getByLabel(/مبلغ شارژ/)
      const submitBtn = page.getByRole("button", { name: "شارژ کیف پول" })
      await amountInput.waitFor({ timeout: 20_000 })
      await page.getByText(/محدوده مجاز شارژ با درگاه سپ:/).waitFor({ timeout: 15_000 })
      await page.getByText(formatToman(SEP_MIN_AMOUNT_RIAL)).waitFor()
      await page.getByText(formatToman(SEP_MAX_AMOUNT_RIAL)).waitFor()

      await assertRtlAndLayout(page, { width: 1280, height: 900 }, [
        { name: "amount-input", locator: amountInput },
        { name: "submit-button", locator: submitBtn },
      ])
      await page.setViewportSize({ width: 390, height: 844 })
      await assertRtlAndLayout(page, { width: 390, height: 844 }, [
        { name: "amount-input", locator: amountInput },
        { name: "submit-button", locator: submitBtn },
      ])
      await page.setViewportSize({ width: 1280, height: 900 })
      await wait(300)

      // Start tracking Server Action POSTs only after initial wallet queries settle.
      page.on("request", (req: any) => {
        if (req.method() === "POST" && new URL(req.url()).pathname === "/account/wallet") {
          walletActionPosts.push(req.url())
        }
      })

      // Initially empty -> disabled
      expect(await submitBtn.isDisabled()).toBe(true)

      // Nearest representable Toman below min: 999
      await amountInput.click()
      await amountInput.fill("999")
      await page.getByRole("alert").filter({ hasText: /مبلغ شارژ برای درگاه سپ باید بین/ }).waitFor()
      expect(await submitBtn.isDisabled()).toBe(true)
      await amountInput.press("Enter")
      await wait(250)
      expect(walletActionPosts).toHaveLength(0)
      expect(await topUps.listWalletTopUps({ customer_id: customerId })).toHaveLength(0)

      // Nearest representable Toman above max: 100,000,001
      await amountInput.fill("100000001")
      await page.getByRole("alert").filter({ hasText: /مبلغ شارژ برای درگاه سپ باید بین/ }).waitFor()
      expect(await submitBtn.isDisabled()).toBe(true)
      await amountInput.press("Enter")
      await wait(250)
      expect(walletActionPosts).toHaveLength(0)
      expect(await topUps.listWalletTopUps({ customer_id: customerId })).toHaveLength(0)

      // Valid min: 1,000 Toman -> enabled
      await amountInput.fill("1000")
      expect(await submitBtn.isDisabled()).toBe(false)

      // Valid max: 100,000,000 Toman -> enabled and submits via keyboard Enter
      await amountInput.fill("100000000")
      expect(await submitBtn.isDisabled()).toBe(false)
      await amountInput.press("Enter")
      await page.waitForURL(/\/payment\/wallet\/sep\/fixture\/sepfx_/, { timeout: 20_000 })
      const created = await topUps.listWalletTopUps({ customer_id: customerId })
      expect(created).toHaveLength(1)
      expect(Number(created[0].amount)).toBe(SEP_MAX_AMOUNT_RIAL)
      expect(created[0].gateway).toBe("sep")
    } finally {
      await context.close()
    }
  })
})
