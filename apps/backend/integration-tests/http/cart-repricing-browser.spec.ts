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

type Gate = { promise: Promise<void>; release: () => void }

function createGate(): Gate {
  let release!: () => void
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  return { promise, release }
}

type CartBrowserHook = {
  holdNextLineItem?: { started: Gate; releaseGate: Gate }
  holdNextRefreshBeforeRun?: { started: Gate; releaseGate: Gate }
  holdNextRefreshResponse?: { started: Gate; releaseGate: Gate; capturedRevision?: string }
  holdNextSepResponse?: { started: Gate; releaseGate: Gate }
  refreshRevisions: string[]
  sepCalls: Array<{ status: number; submittedRevision?: string; returnedRevision?: string; code?: string }>
}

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
  const cartHooks = new Map<string, CartBrowserHook>()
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

    app = await startSepTestApp((expressApp) => {
      expressApp.use("/store/carts/:id/line-items/:line_id", (req, res, next) => {
        if (req.method !== "POST") return next()
        const hook = cartHooks.get(req.params.id)
        if (!hook?.holdNextLineItem) return next()
        const held = hook.holdNextLineItem
        hook.holdNextLineItem = undefined
        held.started.release()
        void held.releaseGate.promise.then(() => {
          if (!res.writableEnded) next()
        })
      })

      expressApp.use("/store/carts/:id/refresh-pricing", (req, res, next) => {
        if (req.method !== "POST") return next()
        const hook = cartHooks.get(req.params.id)
        if (!hook) return next()
        const originalJson = res.json.bind(res)
        res.json = (body: any) => {
          if (typeof body?.quote_revision === "string") {
            hook.refreshRevisions.push(body.quote_revision)
          }
          if (hook.holdNextRefreshResponse) {
            const held = hook.holdNextRefreshResponse
            hook.holdNextRefreshResponse = undefined
            held.capturedRevision = typeof body?.quote_revision === "string" ? body.quote_revision : undefined
            held.started.release()
            void held.releaseGate.promise.then(() => {
              if (!res.writableEnded) originalJson(body)
            })
            return res
          }
          return originalJson(body)
        }
        if (hook.holdNextRefreshBeforeRun) {
          const held = hook.holdNextRefreshBeforeRun
          hook.holdNextRefreshBeforeRun = undefined
          held.started.release()
          void held.releaseGate.promise.then(() => {
            if (!res.writableEnded) next()
          })
          return
        }
        next()
      })

      expressApp.use("/store/carts/:cart_id/sep-payment", (req, res, next) => {
        if (req.method !== "POST") return next()
        const hook = cartHooks.get(req.params.cart_id)
        if (!hook) return next()
        const originalJson = res.json.bind(res)
        res.json = (body: any) => {
          const reqBody = (req as any).validatedBody ?? (req as any).body
          hook.sepCalls.push({
            status: res.statusCode,
            submittedRevision: typeof reqBody?.quote_revision === "string" ? reqBody.quote_revision : undefined,
            returnedRevision: typeof body?.quote_revision === "string" ? body.quote_revision : undefined,
            code: typeof body?.code === "string" ? body.code : undefined,
          })
          if (hook.holdNextSepResponse) {
            const held = hook.holdNextSepResponse
            hook.holdNextSepResponse = undefined
            held.started.release()
            void held.releaseGate.promise.then(() => {
              if (!res.writableEnded) originalJson(body)
            })
            return res
          }
          return originalJson(body)
        }
        next()
      })
    })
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
      {
        actor_id: admin.id,
        actor_type: "user",
        auth_identity_id: `admin-${suffix}`,
        app_metadata: { roles: ["role_super_admin"] },
      },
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

  const openGuestContext = async (cartId: string, traceName?: string) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    await context.route("**/*", (route: any) => {
      const reqOrigin = new URL(route.request().url()).origin
      if (reqOrigin === storefrontOrigin || reqOrigin === app.baseUrl) {
        return route.continue()
      }
      return route.abort()
    })
    await context.addCookies([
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

  const assertCachedCartSnapshot = async (
    page: any,
    cartId: string,
    expectedQuantity: number,
    expectedTotal: number,
  ) => {
    await page.getByRole("button", { name: "Open Tanstack query devtools" }).click()
    for (const key of ["current", "checkout"]) {
      await page.getByLabel(`Query key ["carts","${key}"]`, { exact: true }).click()
      await page.getByRole("button", { name: "Bulk Edit Data" }).click()
      const editor = page.getByRole("textbox", { name: "Edit query data as JSON" })
      const snapshot = JSON.parse(await editor.inputValue())
      expect(snapshot.id).toBe(cartId)
      expect(snapshot.items).toHaveLength(1)
      expect(snapshot.items[0].quantity).toBe(expectedQuantity)
      expect(snapshot.total).toBe(expectedTotal)
      await page.getByRole("button", { name: "Cancel", exact: true }).click()
    }
    await page.getByRole("button", { name: "Close Tanstack query devtools", exact: true }).click()
  }

  const observeReleasedCheckoutAction = async (page: any, releaseFn: () => void) => {
    const responsePromise = page.waitForResponse((response: any) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/account/checkout" &&
      Boolean(response.request().headers()["next-action"]),
    )
    releaseFn()
    const response = await responsePromise
    expect(response.status()).toBe(200)
    await page.evaluate(() => new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    ))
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

  it("CHECKOUT-BROWSER-01: refreshes guest /cart prices in Toman, preserves cart & sign-in flow, and recovers from failed refresh on Retry", async () => {
    const { productId, variantId } = await createVariant(50_000, "مهمان")

    const cartResp = await storePost("/store/carts", {
      region_id: regionId,
      sales_channel_id: salesChannelId,
    })
    expect(cartResp.status).toBe(200)
    const guestCart = (await cartResp.json()).cart
    const addResp = await storePost(`/store/carts/${guestCart.id}/line-items`, {
      variant_id: variantId,
      quantity: 2,
    })
    expect(addResp.status).toBe(200)
    const addedCart = (await addResp.json()).cart
    expect(addedCart.total).toBe(100_000)

    // Update catalog price before guest visits /cart: 50,000 -> 75,000 IRR (qty 2 -> 150,000 IRR)
    await setVariantPrice(productId, variantId, 75_000)

    const { context, page, closeWithTrace } = await openGuestContext(guestCart.id, "trace-guest-cart-repricing")
    try {
      await page.goto(`${storefrontOrigin}/cart`, { waitUntil: "domcontentloaded" })

      await page.getByText("قیمت یک یا چند کالا در سبد خرید به قیمت فعلی فروشگاه به‌روزرسانی شد.").waitFor({ timeout: 20_000 })
      await page.locator('[data-testid="product-unit-price"]').getByText(formatToman(75_000)).waitFor()
      await page.locator('[data-testid="product-price"]').getByText(formatToman(150_000)).waitFor()
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(150_000)).waitFor()

      expect(await page.locator('[data-testid="product-select-button"]').inputValue()).toBe("2")
      const cookiesAfterRefresh = await context.cookies(storefrontOrigin)
      expect(cookiesAfterRefresh.find((c: { name: string }) => c.name === "_medusa_cart_id")?.value).toBe(guestCart.id)

      const signInButton = page.locator('[data-testid="sign-in-button"]')
      await signInButton.waitFor({ state: "visible", timeout: 10_000 })
      expect(await signInButton.getAttribute("href")).toBe("/account?callbackUrl=/cart")
      expect(await page.locator('[data-testid="checkout-button"]').isDisabled()).toBe(true)

      await assertRtlAndLayout(page, { width: 1280, height: 900 }, [
        { name: "sign-in-button", locator: signInButton },
        { name: "cart-total", locator: page.locator('[data-testid="cart-total"]') },
        { name: "checkout-button", locator: page.locator('[data-testid="checkout-button"]') },
      ])
      await page.setViewportSize({ width: 390, height: 844 })
      await assertRtlAndLayout(page, { width: 390, height: 844 }, [
        { name: "sign-in-button", locator: signInButton },
        { name: "cart-total", locator: page.locator('[data-testid="cart-total"]') },
        { name: "checkout-button", locator: page.locator('[data-testid="checkout-button"]') },
      ])
      await page.setViewportSize({ width: 1280, height: 900 })

      // Exercise failed refresh (price unavailable) followed by successful Retry
      await setVariantPrice(productId, variantId, null)
      await page.reload({ waitUntil: "domcontentloaded" })

      const retryButton = page.getByRole("button", { name: "تلاش مجدد" })
      await retryButton.waitFor({ timeout: 20_000 })
      const errorAlert = page.locator('[role="alert"]').filter({ hasText: /قیمت/ })
      await errorAlert.waitFor()
      expect(await page.locator('[data-testid="product-select-button"]').inputValue()).toBe("2")
      expect(await page.locator('[data-testid="checkout-button"]').isDisabled()).toBe(true)
      await signInButton.waitFor({ state: "visible" })
      const cookiesAfterFailure = await context.cookies(storefrontOrigin)
      expect(cookiesAfterFailure.find((c: { name: string }) => c.name === "_medusa_cart_id")?.value).toBe(guestCart.id)

      await setVariantPrice(productId, variantId, 60_000)
      await retryButton.click()

      await errorAlert.waitFor({ state: "detached", timeout: 20_000 })
      await page.getByText("قیمت یک یا چند کالا در سبد خرید به قیمت فعلی فروشگاه به‌روزرسانی شد.").waitFor({ timeout: 20_000 })
      await page.locator('[data-testid="product-unit-price"]').getByText(formatToman(60_000)).waitFor()
      await page.locator('[data-testid="product-price"]').getByText(formatToman(120_000)).waitFor()
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(120_000)).waitFor()
      expect(await page.locator('[data-testid="product-select-button"]').inputValue()).toBe("2")
      const cookiesAfterRetry = await context.cookies(storefrontOrigin)
      expect(cookiesAfterRetry.find((c: { name: string }) => c.name === "_medusa_cart_id")?.value).toBe(guestCart.id)

      // Verify guest sign-in flow remains available
      await signInButton.click()
      await page.waitForURL((url: URL) => url.pathname === "/account" && url.searchParams.get("callbackUrl") === "/cart", {
        timeout: 20_000,
      })
    } finally {
      await closeWithTrace()
    }
  })

  it("CHECKOUT-QUOTE-08: blocks unresolved quantity edits, ignores a late superseded quantity-quote response during newer save, and enforces SEP 409 reconfirmation with zero side effects", async () => {
    const { productId, variantId } = await createVariant(50_000, "تایید-قیمت-۰۸")
    const { token, cartId } = await createCustomerWithCart([{ variantId, quantity: 1 }])
    const { page, closeWithTrace } = await openAuthenticatedContext(token, cartId, "trace-checkout-quote-08")
    const admissions = checkoutAdmissions(app.container)
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)

    const lineItemGate1 = { started: createGate(), releaseGate: createGate() }
    const beforeRefreshGate = { started: createGate(), releaseGate: createGate() }
    const staleRefreshGate: { started: Gate; releaseGate: Gate; capturedRevision?: string } = {
      started: createGate(),
      releaseGate: createGate(),
    }
    const lineItemGate2 = { started: createGate(), releaseGate: createGate() }
    const sepGate = { started: createGate(), releaseGate: createGate() }

    const hook: CartBrowserHook = {
      refreshRevisions: [],
      sepCalls: [],
    }
    cartHooks.set(cartId, hook)

    try {
      await page.goto(`${storefrontOrigin}/account/checkout`, { waitUntil: "domcontentloaded" })
      await page.getByRole("button", { name: "ادامه به بازبینی سفارش" }).click()
      const payButton = page.getByRole("button", { name: "پرداخت و ثبت سفارش" })
      const enabledPay = payButton.and(page.locator(":enabled"))
      const plus = page.getByRole("button", { name: "افزایش تعداد" })
      const minus = page.getByRole("button", { name: "کاهش تعداد" })
      const quantityLabel = page.getByLabel("تعداد", { exact: true })
      const cartTotal = page.locator('[data-testid="cart-total"]')

      await enabledPay.waitFor({ timeout: 20_000 })
      await cartTotal.getByText(formatToman(50_000)).waitFor()

      // Unresolved current quantity edit (debounce -> in-flight save) keeps payment disabled and serializes line-item saves.
      hook.holdNextLineItem = lineItemGate1
      await plus.click()
      expect(await quantityLabel.textContent()).toBe("2")
      expect(await payButton.isDisabled()).toBe(true)
      expect(hook.sepCalls).toHaveLength(0)

      await lineItemGate1.started.promise
      expect(await payButton.isDisabled()).toBe(true)
      expect(await plus.isDisabled()).toBe(true)
      expect(await minus.isDisabled()).toBe(true)
      await payButton.evaluate((btn) => (btn as HTMLButtonElement).click())
      expect(hook.sepCalls).toHaveLength(0)

      // Persist qty=2 at 50,000 IRR (100,000 IRR total in caches), then reprice refresh-pricing #1 to 60,000 IRR (120,000 IRR).
      hook.holdNextRefreshBeforeRun = beforeRefreshGate
      hook.holdNextRefreshResponse = staleRefreshGate
      lineItemGate1.releaseGate.release()
      await beforeRefreshGate.started.promise
      await setVariantPrice(productId, variantId, 60_000)
      beforeRefreshGate.releaseGate.release()

      await staleRefreshGate.started.promise
      expect(await payButton.isDisabled()).toBe(true)

      // Start qty=3 edit and release the superseded qty=2 refresh-pricing response while qty=3 save is in flight.
      hook.holdNextLineItem = lineItemGate2
      await plus.click()
      await lineItemGate2.started.promise
      await observeReleasedCheckoutAction(page, () => staleRefreshGate.releaseGate.release())

      expect(await quantityLabel.textContent()).toBe("3")
      expect(await payButton.isDisabled()).toBe(true)
      await payButton.evaluate((btn) => (btn as HTMLButtonElement).click())
      expect(hook.sepCalls).toHaveLength(0)
      await assertCachedCartSnapshot(page, cartId, 2, 100_000)

      // Complete qty=3 save (180,000 IRR) and accept its real quote.
      lineItemGate2.releaseGate.release()
      await enabledPay.waitFor({ timeout: 20_000 })
      await cartTotal.getByText(formatToman(180_000)).waitFor()
      const latestRevision = hook.refreshRevisions.at(-1)
      expect(latestRevision).toBeTruthy()
      expect(latestRevision).not.toBe(staleRefreshGate.capturedRevision)
      await assertCachedCartSnapshot(page, cartId, 3, 180_000)

      // Trigger real Admin price drift: 60,000 -> 80,000 IRR (qty=3 => 240,000 IRR).
      await setVariantPrice(productId, variantId, 80_000)

      // 1st explicit Pay click submits latestRevision once; 409 conflict leaves 0 admissions, 0 sessions, 0 orders.
      hook.holdNextSepResponse = sepGate
      await payButton.click()
      await sepGate.started.promise
      expect(hook.sepCalls).toHaveLength(1)
      expect(hook.sepCalls[0].submittedRevision).toBe(latestRevision)
      expect(hook.sepCalls[0].status).toBe(409)
      expect(hook.sepCalls[0].code).toBe("cart_price_changed")
      expect(await quantityLabel.textContent()).toBe("3")
      expect(await cartTotal.getAttribute("data-value")).toBe("180000")

      sepGate.releaseGate.release()
      const notice = page.locator('[role="alert"]').filter({ hasText: "تغییر قیمت سبد خرید" })
      await notice.waitFor({ timeout: 20_000 })
      await notice.getByText(formatToman(180_000)).waitFor()
      await notice.getByText(formatToman(240_000)).waitFor()
      await enabledPay.waitFor({ timeout: 20_000 })
      expect(new URL(page.url()).pathname).toBe("/account/checkout")
      expect(await quantityLabel.textContent()).toBe("3")
      await cartTotal.getByText(formatToman(240_000)).waitFor()
      await assertCachedCartSnapshot(page, cartId, 3, 240_000)

      expect(await admissions.listCheckoutAdmissions({ cart_id: cartId })).toHaveLength(0)
      const { data: cartRows } = await query.graph({
        entity: "cart",
        fields: ["payment_collection.payment_sessions.id"],
        filters: { id: cartId },
      })
      expect(cartRows[0]?.payment_collection?.payment_sessions ?? []).toHaveLength(0)
      expect(await ordersFor(cartId)).toHaveLength(0)
      expect(hook.sepCalls).toHaveLength(1)

      // 2nd explicit Pay click submits the refreshed conflict revision and creates exactly 1 fixture gateway link.
      await payButton.click()
      await page.waitForURL(/\/payment\/gateways\/sep\/fixture\/sepfx_/, { timeout: 20_000 })
      expect(hook.sepCalls).toHaveLength(2)
      expect(hook.sepCalls[1].submittedRevision).toBe(hook.sepCalls[0].returnedRevision)
      expect(hook.sepCalls[1].status).toBe(200)

      const attempt = await admissions.activeForCart(cartId)
      expect(attempt).toBeTruthy()
      expect(Number(attempt!.amount)).toBe(240_000)
      expect(attempt!.payment_session_id).toBeTruthy()
      expect(await admissions.listSepGatewayFixtures({ attempt_id: attempt!.id })).toHaveLength(1)
    } finally {
      lineItemGate1.releaseGate.release()
      beforeRefreshGate.releaseGate.release()
      staleRefreshGate.releaseGate.release()
      lineItemGate2.releaseGate.release()
      sepGate.releaseGate.release()
      cartHooks.delete(cartId)
      await closeWithTrace()
    }
  })
})
