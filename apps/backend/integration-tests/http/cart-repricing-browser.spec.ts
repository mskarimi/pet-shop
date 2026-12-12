import { execFile, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import fs from "node:fs"
import { createServer } from "node:net"
import path from "node:path"
import { setTimeout as wait } from "node:timers/promises"
import { promisify } from "node:util"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createProductsWorkflow,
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

import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(180_000)

const execFileAsync = promisify(execFile)
const storefrontBrowser = process.env.SEP_STOREFRONT_PLAYWRIGHT_MODULE
const describeBrowser = storefrontBrowser ? describe : describe.skip

const formatToman = (rialAmount: number) =>
  `${new Intl.NumberFormat("fa-IR").format(rialAmount / 10)} تومان`

describeBrowser("Cart repricing real-browser Storefront verification", () => {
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
  const evidenceDir = process.env.CART_REPRICING_EVIDENCE_DIR?.trim() || ""

  const saveScreenshot = async (page: any, name: string) => {
    if (!evidenceDir) return
    await page.screenshot({ path: path.join(evidenceDir, name), fullPage: true })
  }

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
      await el.waitFor({ state: "visible", timeout: 10_000 })
      const box = await el.boundingBox()
      const direction = await el.evaluate((node: HTMLElement) => getComputedStyle(node).direction)
      expect(box).not.toBeNull()
      expect(direction).toBe("rtl")
      expect(box!.width).toBeGreaterThan(20)
      expect(box!.height).toBeGreaterThan(16)
      expect(box!.x).toBeGreaterThanOrEqual(-1)
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1)
    }
  }

  beforeAll(async () => {
    if (evidenceDir) {
      fs.mkdirSync(evidenceDir, { recursive: true })
    }

    app = await startSepTestApp()
    const { container } = app
    const suffix = randomUUID()
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: { regions: [{ name: `Reprice Browser ${suffix}`, currency_code: "irr" }] },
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

    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({ name: `Reprice Browser ${suffix}` })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: `Reprice Browser ${suffix}`, type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token

    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `Reprice Browser loc ${suffix}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: [salesChannelId] } })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `Reprice Browser profile ${suffix}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `Reprice Browser set ${suffix}`, type: "shipping",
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
          name: `Reprice Browser zone ${suffix}`,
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
        type: { label: "Free", description: "Free", code: `free-browser-${suffix}` },
        prices: [{ region_id: regionId, amount: 0 }],
        rules: [],
      }],
    })

    const admin = await container.resolve(Modules.USER).createUsers({ email: `reprice-browser-admin-${suffix}@example.test` })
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
      if (storefrontProc.exitCode !== null || attempt > 60) {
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

  const setVariantPrice = async (productId: string, variantId: string, irrAmount: number | null) => {
    const resp = await adminPost(`/admin/products/${productId}/variants/${variantId}`, {
      prices: irrAmount === null ? [] : [{ amount: irrAmount, currency_code: "irr" }],
    })
    expect(resp.status).toBe(200)
  }

  const createVariant = async (irrAmount: number, titleSuffix: string) => {
    const suffix = randomUUID()
    const { result: [product] } = await createProductsWorkflow(app.container).run({
      input: {
        products: [{
          title: `کالای تستی ${titleSuffix} ${suffix.slice(0, 6)}`,
          status: "published",
          sales_channels: [{ id: salesChannelId }],
          options: [{ title: "نوع", values: ["عادی"] }],
          variants: [{
            title: "عادی",
            sku: `browser-${suffix}`,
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
    const email = `browser-cust-${suffix}@example.test`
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
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `bcust-${suffix}` },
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

  const openAuthenticatedContext = async (token: string, cartId: string, traceName?: string) => {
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
      { name: "_medusa_cart_id", value: cartId, url: storefrontOrigin },
    ])
    if (evidenceDir && traceName) {
      await context.tracing.start({ screenshots: true, snapshots: true })
    }
    const page = await context.newPage()
    const closeWithTrace = async () => {
      if (evidenceDir && traceName) {
        await context.tracing.stop({ path: path.join(evidenceDir, `${traceName}.zip`) })
      }
      await context.close()
    }
    return { context, page, closeWithTrace }
  }

  const ordersFor = async (cartId: string) => {
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } })
    return data
  }

  it("Scenario 1 & 5: updates cart and checkout review in Toman after price increase and decrease, with clean RTL desktop/mobile layout", async () => {
    const { productId, variantId } = await createVariant(50_000, "تغییر قیمت")
    const { token, cartId } = await createCustomerWithCart([{ variantId, quantity: 1 }])
    const { page, closeWithTrace } = await openAuthenticatedContext(token, cartId, "trace-scenario-1")

    try {
      // Increase: 50,000 -> 75,000 IRR (7,500 Toman)
      await setVariantPrice(productId, variantId, 75_000)
      await page.goto(`${storefrontOrigin}/cart`, { waitUntil: "domcontentloaded" })

      await page.getByText("قیمت یک یا چند کالا در سبد خرید به قیمت فعلی فروشگاه به‌روزرسانی شد.").waitFor({ timeout: 20_000 })
      await page.locator('[data-testid="product-unit-price"]').getByText(formatToman(75_000)).waitFor()
      await page.locator('[data-testid="product-price"]').getByText(formatToman(75_000)).waitFor()
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(75_000)).waitFor()
      await assertRtlAndLayout(page, { width: 1280, height: 900 }, [
        { name: "cart-total", locator: page.locator('[data-testid="cart-total"]') },
        { name: "checkout-button", locator: page.locator('[data-testid="checkout-button"]') },
      ])
      await saveScreenshot(page, "scenario1-cart-increase-desktop.png")

      await page.locator('[data-testid="checkout-button"]').click()
      await page.waitForURL(/\/account\/checkout/, { timeout: 20_000 })
      await page.getByRole("button", { name: "ادامه به بازبینی سفارش" }).click()
      await page.getByRole("button", { name: "پرداخت و ثبت سفارش" }).waitFor({ timeout: 20_000 })
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(75_000)).waitFor()

      // Decrease: 75,000 -> 35,000 IRR (3,500 Toman)
      await setVariantPrice(productId, variantId, 35_000)
      await page.goto(`${storefrontOrigin}/cart`, { waitUntil: "domcontentloaded" })
      await page.getByText("قیمت یک یا چند کالا در سبد خرید به قیمت فعلی فروشگاه به‌روزرسانی شد.").waitFor({ timeout: 20_000 })
      await page.locator('[data-testid="product-unit-price"]').getByText(formatToman(35_000)).waitFor()
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(35_000)).waitFor()

      await page.goto(`${storefrontOrigin}/account/checkout`, { waitUntil: "domcontentloaded" })
      await page.getByRole("button", { name: "ادامه به بازبینی سفارش" }).click()
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((el) =>
            el.textContent?.includes("پرداخت و ثبت سفارش"),
          ) as HTMLButtonElement | undefined
          return Boolean(btn && !btn.disabled)
        },
        undefined,
        { timeout: 20_000 },
      )
      await page.locator('[data-testid="product-unit-price"]').getByText(formatToman(35_000)).waitFor()
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(35_000)).waitFor()
      await saveScreenshot(page, "scenario1-checkout-decrease-desktop.png")

      await page.setViewportSize({ width: 390, height: 844 })
      await assertRtlAndLayout(page, { width: 390, height: 844 }, [
        { name: "cart-total", locator: page.locator('[data-testid="cart-total"]') },
        { name: "pay-button", locator: page.getByRole("button", { name: "پرداخت و ثبت سفارش" }) },
      ])
    } finally {
      await closeWithTrace()
    }
  })

  it("Scenario 2a & 5: catches Admin price edit on open review for SEP, shows Persian notice with zero side effects, and pays exact new Rial amount on 2nd click", async () => {
    const { productId, variantId } = await createVariant(50_000, "سپ")
    const { token, cartId } = await createCustomerWithCart([{ variantId, quantity: 1 }])
    const { page, closeWithTrace } = await openAuthenticatedContext(token, cartId, "trace-scenario-2a-sep")
    const admissions = checkoutAdmissions(app.container)

    try {
      await page.goto(`${storefrontOrigin}/account/checkout`, { waitUntil: "domcontentloaded" })
      await page.getByRole("button", { name: "ادامه به بازبینی سفارش" }).click()
      const payButton = page.getByRole("button", { name: "پرداخت و ثبت سفارش" })
      await payButton.waitFor({ timeout: 20_000 })
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((el) =>
            el.textContent?.includes("پرداخت و ثبت سفارش"),
          ) as HTMLButtonElement | undefined
          return Boolean(btn && !btn.disabled)
        },
        undefined,
        { timeout: 20_000 },
      )
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(50_000)).waitFor()

      // Separate session Admin price update: 50,000 -> 80,000 IRR
      await setVariantPrice(productId, variantId, 80_000)

      // 1st click: stays on review, shows conflict notice, zero admissions/links/sessions/orders
      await payButton.click()
      const notice = page.locator('[role="alert"]').filter({ hasText: "تغییر قیمت سبد خرید" })
      await notice.waitFor({ timeout: 20_000 })
      await notice.getByText(formatToman(50_000)).waitFor()
      await notice.getByText(formatToman(80_000)).waitFor()
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(80_000)).waitFor()
      expect(new URL(page.url()).pathname).toBe("/account/checkout")
      expect(await admissions.listCheckoutAdmissions({ cart_id: cartId })).toHaveLength(0)
      expect(await ordersFor(cartId)).toHaveLength(0)

      await assertRtlAndLayout(page, { width: 1280, height: 900 }, [
        { name: "conflict-notice", locator: notice },
        { name: "cart-total", locator: page.locator('[data-testid="cart-total"]') },
        { name: "pay-button", locator: payButton },
      ])
      await saveScreenshot(page, "scenario2a-sep-conflict-desktop.png")

      await page.setViewportSize({ width: 390, height: 844 })
      await assertRtlAndLayout(page, { width: 390, height: 844 }, [
        { name: "conflict-notice", locator: notice },
        { name: "pay-button", locator: payButton },
      ])
      await saveScreenshot(page, "scenario2a-sep-conflict-mobile.png")
      await page.setViewportSize({ width: 1280, height: 900 })

      // 2nd click: initiates fixture SEP payment at exact 80,000 IRR
      await payButton.click()
      await page.waitForURL(/\/payment\/gateways\/sep\/fixture\/sepfx_/, { timeout: 20_000 })
      const attempt = await admissions.activeForCart(cartId)
      expect(attempt).toBeTruthy()
      expect(Number(attempt!.amount)).toBe(80_000)
      expect(attempt!.payment_session_id).toBeTruthy()
      expect(await admissions.listSepGatewayFixtures({ attempt_id: attempt!.id })).toHaveLength(1)

      await page.getByRole("button", { name: /Pay with SEP fixture/i }).click()
      await page.waitForURL(/\/payment-result\?result_id=/, { timeout: 20_000 })
      await reconcileFixtureSep(app.container, attempt!.id, new Date())
      await page.reload({ waitUntil: "domcontentloaded" })
      await page.getByRole("heading", { name: "پرداخت با موفقیت انجام شد" }).waitFor({ timeout: 20_000 })
      const applied = await admissions.retrieveCheckoutAdmission(attempt!.id)
      expect(applied.status).toBe("applied")
      expect(Number(applied.amount)).toBe(80_000)
      expect(await ordersFor(cartId)).toHaveLength(1)
    } finally {
      await closeWithTrace()
    }
  })

  it("Scenario 2b: catches Admin price edit on open review for Wallet checkout, creates zero debit on 1st click, and completes exact new Rial debit on 2nd click", async () => {
    const { productId, variantId } = await createVariant(60_000, "کیف پول")
    const { token, wallet, storeCredit, cartId } = await createCustomerWithCart([{ variantId, quantity: 1 }], 200_000)
    const { page, closeWithTrace } = await openAuthenticatedContext(token, cartId, "trace-scenario-2b-wallet")
    const admissions = checkoutAdmissions(app.container)

    try {
      await page.goto(`${storefrontOrigin}/account/checkout`, { waitUntil: "domcontentloaded" })
      await page.getByRole("button", { name: "ادامه به بازبینی سفارش" }).click()
      const walletMethod = page.getByRole("button", { name: /پرداخت با کیف پول/ })
      await walletMethod.waitFor({ timeout: 20_000 })
      await walletMethod.click()
      expect(await walletMethod.getAttribute("aria-pressed")).toBe("true")
      const payButton = page.getByRole("button", { name: "پرداخت و ثبت سفارش" })
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((el) =>
            el.textContent?.includes("پرداخت و ثبت سفارش"),
          ) as HTMLButtonElement | undefined
          return Boolean(btn && !btn.disabled)
        },
        undefined,
        { timeout: 20_000 },
      )

      // Separate session Admin price update: 60,000 -> 90,000 IRR
      await setVariantPrice(productId, variantId, 90_000)

      // 1st click: conflict, zero wallet debit, zero admission, zero order
      await payButton.click()
      const notice = page.locator('[role="alert"]').filter({ hasText: "تغییر قیمت سبد خرید" })
      await notice.waitFor({ timeout: 20_000 })
      await notice.getByText(formatToman(60_000)).waitFor()
      await notice.getByText(formatToman(90_000)).waitFor()
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(90_000)).waitFor()
      expect(new URL(page.url()).pathname).toBe("/account/checkout")
      expect(await admissions.listCheckoutAdmissions({ cart_id: cartId })).toHaveLength(0)
      expect((await storeCredit.listAccountTransactions({ account_id: wallet.id }))
        .filter((tx) => tx.type === "debit")).toHaveLength(0)
      expect(await ordersFor(cartId)).toHaveLength(0)
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((el) =>
            el.textContent?.includes("پرداخت و ثبت سفارش"),
          ) as HTMLButtonElement | undefined
          return Boolean(btn && !btn.disabled)
        },
        undefined,
        { timeout: 20_000 },
      )
      await wait(250)
      await saveScreenshot(page, "scenario2b-wallet-conflict-desktop.png")

      // 2nd click: completes wallet checkout at exact 90,000 IRR
      await payButton.click()
      await page.waitForURL(/\/payment-result\?wallet_success=1&order_id=/, { timeout: 20_000 })
      expect(await ordersFor(cartId)).toHaveLength(1)
      const debits = (await storeCredit.listAccountTransactions({ account_id: wallet.id }))
        .filter((tx) => tx.type === "debit")
      expect(debits).toHaveLength(1)
      expect(Math.abs(Number(debits[0].amount))).toBe(90_000)
      const stats = await storeCredit.retrieveAccountStats({ account_id: wallet.id })
      expect(Number(stats.balance)).toBe(110_000)
    } finally {
      await closeWithTrace()
    }
  })

  it("Scenario 3: catches equal-total line-price shifts on review submit and requires re-confirmation", async () => {
    const itemA = await createVariant(40_000, "الف")
    const itemB = await createVariant(60_000, "ب")
    const { token, cartId } = await createCustomerWithCart([
      { variantId: itemA.variantId, quantity: 1 },
      { variantId: itemB.variantId, quantity: 1 },
    ])
    const { page, closeWithTrace } = await openAuthenticatedContext(token, cartId, "trace-scenario-3-equal-total")
    const admissions = checkoutAdmissions(app.container)

    try {
      await page.goto(`${storefrontOrigin}/account/checkout`, { waitUntil: "domcontentloaded" })
      await page.getByRole("button", { name: "ادامه به بازبینی سفارش" }).click()
      const payButton = page.getByRole("button", { name: "پرداخت و ثبت سفارش" })
      await payButton.waitFor({ timeout: 20_000 })
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((el) =>
            el.textContent?.includes("پرداخت و ثبت سفارش"),
          ) as HTMLButtonElement | undefined
          return Boolean(btn && !btn.disabled)
        },
        undefined,
        { timeout: 20_000 },
      )
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(100_000)).waitFor()

      // Shift both line prices while keeping total 100,000 IRR (40k+60k -> 50k+50k)
      await setVariantPrice(itemA.productId, itemA.variantId, 50_000)
      await setVariantPrice(itemB.productId, itemB.variantId, 50_000)

      await payButton.click()
      const notice = page.locator('[role="alert"]').filter({ hasText: "تغییر قیمت سبد خرید" })
      await notice.waitFor({ timeout: 20_000 })
      await notice.getByText(/قیمت یک یا چند کالا در سبد خرید تغییر کرده است/).waitFor()
      await notice.getByText(formatToman(100_000)).waitFor()
      expect(await page.locator('[data-testid="product-unit-price"]').filter({ hasText: formatToman(50_000) }).count()).toBe(2)
      expect(await admissions.listCheckoutAdmissions({ cart_id: cartId })).toHaveLength(0)
      await saveScreenshot(page, "scenario3-equal-total-conflict-desktop.png")

      await payButton.click()
      await page.waitForURL(/\/payment\/gateways\/sep\/fixture\/sepfx_/, { timeout: 20_000 })
      const attempt = await admissions.activeForCart(cartId)
      expect(Number(attempt!.amount)).toBe(100_000)
    } finally {
      await closeWithTrace()
    }
  })

  it("Scenario 4 & 5: disables payment on repricing failure with localized Retry, blocks payment during pending quantity edit, and passes RTL mobile/desktop checks", async () => {
    const { productId, variantId } = await createVariant(70_000, "خطا و ویرایش")
    const { token, cartId } = await createCustomerWithCart([{ variantId, quantity: 1 }])
    const { page, closeWithTrace } = await openAuthenticatedContext(token, cartId, "trace-scenario-4-error-and-edit")
    const admissions = checkoutAdmissions(app.container)

    try {
      await page.goto(`${storefrontOrigin}/account/checkout`, { waitUntil: "domcontentloaded" })
      await page.getByRole("button", { name: "ادامه به بازبینی سفارش" }).waitFor({ timeout: 20_000 })

      // 4a: Remove variant price so refresh-pricing fails on review entry
      await setVariantPrice(productId, variantId, null)
      await page.getByRole("button", { name: "ادامه به بازبینی سفارش" }).click()

      const retryButton = page.getByRole("button", { name: "تلاش مجدد" })
      await retryButton.waitFor({ timeout: 20_000 })
      const errorAlert = page.locator('[role="alert"]').filter({ hasText: /قیمت/ })
      await errorAlert.waitFor()
      const payButton = page.getByRole("button", { name: "پرداخت و ثبت سفارش" })
      expect(await payButton.isDisabled()).toBe(true)

      await assertRtlAndLayout(page, { width: 1280, height: 900 }, [
        { name: "error-alert", locator: errorAlert },
        { name: "retry-button", locator: retryButton },
        { name: "pay-button", locator: payButton },
      ])
      await saveScreenshot(page, "scenario4a-refresh-error-desktop.png")

      await page.setViewportSize({ width: 390, height: 844 })
      await assertRtlAndLayout(page, { width: 390, height: 844 }, [
        { name: "error-alert", locator: errorAlert },
        { name: "retry-button", locator: retryButton },
        { name: "pay-button", locator: payButton },
      ])
      await saveScreenshot(page, "scenario4a-refresh-error-mobile.png")
      await page.setViewportSize({ width: 1280, height: 900 })

      // Restore price and click Retry -> enables payment
      await setVariantPrice(productId, variantId, 70_000)
      await retryButton.click()
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((el) =>
            el.textContent?.includes("پرداخت و ثبت سفارش"),
          ) as HTMLButtonElement | undefined
          return Boolean(btn && !btn.disabled)
        },
        undefined,
        { timeout: 20_000 },
      )
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(70_000)).waitFor()

      // 4b: Pending quantity edit disables payment until fresh quote resolves
      await page.route("**/store/carts/*/line-items/*", async (route: any) => {
        await new Promise((resolve) => setTimeout(resolve, 600))
        await route.continue()
      })

      await page.getByRole("button", { name: "افزایش تعداد" }).click()
      expect(await payButton.isDisabled()).toBe(true)
      await page.getByText("پس از تکمیل ویرایش سبد و به‌روزرسانی قیمت‌ها، امکان پرداخت فعال می‌شود.").waitFor()

      // Wait for debounced update + fresh quote refresh -> total 14,000 Toman, pay re-enabled
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(140_000)).waitFor({ timeout: 20_000 })
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((el) =>
            el.textContent?.includes("پرداخت و ثبت سفارش"),
          ) as HTMLButtonElement | undefined
          return Boolean(btn && !btn.disabled)
        },
        undefined,
        { timeout: 20_000 },
      )

      await payButton.click()
      await page.waitForURL(/\/payment\/gateways\/sep\/fixture\/sepfx_/, { timeout: 20_000 })
      const attempt = await admissions.activeForCart(cartId)
      expect(Number(attempt!.amount)).toBe(140_000)
    } finally {
      await closeWithTrace()
    }
  })
})
