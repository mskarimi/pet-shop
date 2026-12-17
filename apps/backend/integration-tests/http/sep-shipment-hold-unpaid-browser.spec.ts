import { spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { createServer } from "node:net"
import { createRequire } from "node:module"
import path from "node:path"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import {
  assignUserRolesWorkflow,
  createApiKeysWorkflow,
  createRegionsWorkflow,
  createServiceZonesWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
} from "@medusajs/medusa/core-flows"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"

import { ORDER_CANCELLATION_MODULE } from "../../src/modules/order-cancellation"
import type OrderCancellationService from "../../src/modules/order-cancellation/service"
import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import { SepGatewayError } from "../../src/modules/payment-sep/jibimo-client"
import SepPaymentProvider from "../../src/modules/payment-sep/provider"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { completeCartWithStoreCreditWorkflow } from "../../src/workflows/cart/complete-cart-with-store-credit"
import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { reconcileSepFollowUp } from "../../src/workflows/order/reconcile-sep-follow-up"
import { readSepFollowUpState } from "../../src/workflows/order/sep-follow-up-state"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(240_000)

const AMOUNT = 50_000
const playwrightModule = process.env.SEP_STOREFRONT_PLAYWRIGHT_MODULE
const maybeDescribe = playwrightModule ? describe : describe.skip

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function freePort(): Promise<number> {
  const probe = createServer()
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject)
    probe.listen(0, "127.0.0.1", resolve)
  })
  const address = probe.address()
  await new Promise<void>((resolve) => probe.close(() => resolve()))
  if (!address || typeof address === "string") throw new Error("Failed to allocate local port")
  return address.port
}

maybeDescribe("SEP shipment hold & unpaid UI in built Admin and Storefront Chrome (ORDER-21, ORDER-24)", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let publishableKey: string
  let regionId: string
  let salesChannelId: string
  let locationId: string
  let freeShippingOptionId: string
  let bootstrapSuperAdminId: string
  let browser: any
  let storefrontProc: ChildProcess | null = null
  let storefrontOrigin = ""
  let prevStorefrontOrigin: string | undefined

  function customerToken(id: string) {
    return generateJwtToken(
      { actor_id: id, actor_type: "customer", auth_identity_id: randomUUID() },
      { secret: "sep-test-jwt", expiresIn: "15m" },
    )
  }

  function adminBearer(id: string) {
    return generateJwtToken(
      { actor_id: id, actor_type: "user", auth_identity_id: randomUUID(), app_metadata: { roles: ["role_super_admin"] } },
      { secret: "sep-test-jwt", expiresIn: "15m" },
    )
  }

  function storeFetch(pathUrl: string, auth: string, body?: Record<string, unknown>) {
    return fetch(app.baseUrl + pathUrl, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": publishableKey,
        Authorization: `Bearer ${auth}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  }

  async function createEmailPassSuperAdmin(label: string) {
    const suffix = randomUUID()
    const email = `sep-ui-${label}-${suffix}@example.test`
    const password = `TestPass!${suffix}`
    const user = await app.container.resolve(Modules.USER).createUsers({ email })
    await assignUserRolesWorkflow(app.container).run({
      input: { user_id: user.id, role_ids: ["role_super_admin"], actor_id: bootstrapSuperAdminId },
    })
    const authService = app.container.resolve(Modules.AUTH)
    const { authIdentity, error } = await authService.register("emailpass", {
      actor_type: "user",
      body: { email, password },
    })
    if (error || !authIdentity) throw new Error(error || "Failed to register admin")
    await authService.updateAuthIdentities({ id: authIdentity.id, app_metadata: { user_id: user.id } })

    const loginRes = await fetch(`${app.baseUrl}/auth/user/emailpass`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    })
    expect(loginRes.status).toBe(200)
    const { token: jwt } = (await loginRes.json()) as { token: string }
    const sessionRes = await fetch(`${app.baseUrl}/auth/session`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jwt}` },
    })
    expect(sessionRes.status).toBe(200)
    const rawCookie = sessionRes.headers.get("set-cookie")
    if (!rawCookie) throw new Error("Missing admin session cookie")
    return {
      id: user.id,
      bearer: adminBearer(user.id),
      cookieName: rawCookie.split(";")[0].split("=")[0],
      cookieValue: rawCookie.split(";")[0].split("=").slice(1).join("="),
    }
  }

  async function openAdminPage(admin: Awaited<ReturnType<typeof createEmailPassSuperAdmin>>) {
    const context = await browser.newContext()
    const base = new URL(app.baseUrl)
    await context.addCookies([
      { name: admin.cookieName, value: admin.cookieValue, domain: base.hostname, path: "/" },
    ])
    const page = await context.newPage()
    return { context, page }
  }

  function unfulfilledCard(page: any) {
    return page
      .locator("div.shadow-elevation-card-rest")
      .filter({ has: page.getByRole("heading", { name: /^Unfulfilled Items$/i }) })
      .first()
  }

  function paymentsCard(page: any) {
    return page
      .locator("div.shadow-elevation-card-rest")
      .filter({ has: page.getByRole("heading", { name: /^Payments$/i }) })
      .first()
  }

  function trackMutations(page: any) {
    const mutations: string[] = []
    const onReq = (req: any) => {
      if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method())) {
        mutations.push(`${req.method()} ${req.url()}`)
      }
    }
    page.on("request", onReq)
    return {
      mutations,
      clear: () => {
        mutations.length = 0
      },
      stop: () => page.off("request", onReq),
    }
  }

  async function createVerifiedSepOrder(backdateMinutes = 5) {
    const { container } = app
    const email = `sep-browser-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email,
      first_name: "SEP",
      last_name: "Tester",
      has_account: true,
    })
    const auth = customerToken(customer.id)
    const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
    const wallet = await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })

    const cartService = container.resolve(Modules.CART)
    const cart = await cartService.createCarts({
      customer_id: customer.id,
      email,
      region_id: regionId,
      sales_channel_id: salesChannelId,
      currency_code: "irr",
      shipping_address: { address_1: "Tehran Test St", country_code: "ir" },
      items: [{ title: "Browser Test Item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
    })
    await cartService.addShippingMethods(cart.id, [
      { name: "Manual browser shipping", shipping_option_id: freeShippingOptionId, amount: 0 },
    ])

    const refresh = await storeFetch(`/store/carts/${cart.id}/refresh-pricing`, auth, {})
    expect(refresh.status).toBe(200)
    const { quote_revision } = await refresh.json()
    const initiation = await storeFetch(`/store/carts/${cart.id}/sep-payment`, auth, { quote_revision })
    expect(initiation.status).toBe(200)
    const { result_id: id, payment_url: link } = await initiation.json()
    const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
    expect(payment.status).toBe(303)

    const admissions = checkoutAdmissions(container)
    const [fixture] = await admissions.listSepGatewayFixtures({ attempt_id: id })
    const paidAt = new Date(Date.now() - backdateMinutes * 60_000)
    const verifyAt = new Date(paidAt.getTime() + 60_000)
    await admissions.updateSepGatewayFixtures({ id: fixture.id, paid_at: paidAt })
    await admissions.updateCheckoutAdmissions({ id, callback_received_at: paidAt, next_check_at: verifyAt })
    await reconcileFixtureSep(container, id, verifyAt)
    const callback = await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })
    expect(callback.status).toBe(302)

    const attempt = await admissions.retrieveCheckoutAdmission(id)
    expect(attempt.status).toBe("applied")
    const order = await container.resolve(Modules.ORDER).retrieveOrder(attempt.order_id!)
    return {
      id,
      attempt,
      fixture,
      orderId: attempt.order_id!,
      displayId: order.display_id!,
      customer,
      auth,
      wallet,
      storeCredit,
      admissions,
    }
  }

  async function assignLegacy24hSchedule(ctx: Awaited<ReturnType<typeof createVerifiedSepOrder>>, hoursAgo = 1) {
    const legacyDue = new Date(Date.now() + (24 - hoursAgo) * 60 * 60_000)
    await ctx.admissions.updateCheckoutAdmissions({
      id: ctx.id,
      follow_up_control: { automatic: [], closed: false, uncertain: false },
      follow_up_due_at: legacyDue,
      next_check_at: legacyDue,
      follow_up_passed_at: null,
    })
    return legacyDue
  }

  async function createPaidWalletOrder() {
    const { container } = app
    const email = `wallet-browser-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
    const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
    const wallet = await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
    await storeCredit.creditAccounts([{ account_id: wallet.id, amount: AMOUNT * 2, reference: "seed", reference_id: randomUUID() }])

    const cartService = container.resolve(Modules.CART)
    const cart = await cartService.createCarts({
      customer_id: customer.id,
      email,
      region_id: regionId,
      sales_channel_id: salesChannelId,
      currency_code: "irr",
      shipping_address: { address_1: "Tehran Wallet St", country_code: "ir" },
      items: [{ title: "Wallet Browser Item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
    })
    await cartService.addShippingMethods(cart.id, [
      { name: "Manual browser shipping", shipping_option_id: freeShippingOptionId, amount: 0 },
    ])
    const auth = customerToken(customer.id)
    const { quote_revision } = await (await storeFetch(`/store/carts/${cart.id}/refresh-pricing`, auth, {})).json()
    const { result: completed } = await completeCartWithStoreCreditWorkflow(container).run({
      input: { cart_id: cart.id, customer_id: customer.id, quote_revision },
    })
    return { orderId: completed.order_id! }
  }

  beforeAll(async () => {
    const medusaRequire = createRequire(require.resolve("@medusajs/medusa/package.json"))
    const { serve } = medusaRequire("@medusajs/admin-bundler") as {
      serve: (opts: { outDir: string; path: string }) => Promise<any>
    }
    const adminOutDir = path.resolve(process.cwd(), ".medusa/server/public/admin")
    const adminRouter = await serve({ outDir: adminOutDir, path: "/app" })
    app = await startSepTestApp((expressApp) => {
      expressApp.use("/app", adminRouter)
    })

    const { container } = app
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: {
        regions: [{
          name: `SEP Browser UI ${randomUUID()}`,
          currency_code: "irr",
          payment_providers: [SEP_PROVIDER_ID, "pp_system_default"],
        }],
      },
    })
    regionId = region.id
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({
      name: `SEP Browser UI ${randomUUID()}`,
    })
    salesChannelId = channel.id
    const envLocalPath = path.resolve(process.cwd(), "../storefront/.env.local")
    const bakedPublishableKey = existsSync(envLocalPath)
      ? readFileSync(envLocalPath, "utf8").match(/^NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=(.+)$/m)?.[1]?.trim()
      : undefined
    const apiKeyService = container.resolve(Modules.API_KEY)
    const [existingKey] = bakedPublishableKey
      ? await apiKeyService.listApiKeys({ token: bakedPublishableKey, type: "publishable" }, { take: 1 })
      : []
    let key = existingKey
    if (!key) {
      const { result: [createdKey] } = await createApiKeysWorkflow(container).run({
        input: { api_keys: [{ title: "SEP Browser UI key", type: "publishable", created_by: "" }] },
      })
      if (bakedPublishableKey) {
        const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as {
          raw: (sql: string, bindings: unknown[]) => Promise<unknown>
        }
        await pg.raw(`UPDATE "api_key" SET "token" = ? WHERE "id" = ?`, [bakedPublishableKey, createdKey.id])
        key = { ...createdKey, token: bakedPublishableKey }
      } else {
        key = createdKey
      }
    }
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token

    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `SEP Browser Loc ${randomUUID()}` }] },
    })
    locationId = location.id
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: locationId, add: [salesChannelId] },
    })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `SEP Browser Profile ${randomUUID()}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `SEP Browser Set ${randomUUID()}`,
      type: "shipping",
    })
    const link = container.resolve(ContainerRegistrationKeys.LINK)
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
    })
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
      [Modules.FULFILLMENT]: { fulfillment_set_id: fulfillmentSet.id },
    })
    const { result: [zone] } = await createServiceZonesWorkflow(container).run({
      input: {
        data: [{
          name: `SEP Browser Zone ${randomUUID()}`,
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [{ type: "country", country_code: "ir" }],
        }],
      },
    })
    const { result: [shippingOption] } = await createShippingOptionsWorkflow(container).run({
      input: [{
        name: "Manual browser shipping",
        price_type: "flat",
        service_zone_id: zone.id,
        shipping_profile_id: profile.id,
        provider_id: "manual_manual",
        type: { label: "Manual", description: "Manual", code: `manual-${randomUUID()}` },
        prices: [{ region_id: regionId, amount: 0 }],
        rules: [],
      }],
    })
    freeShippingOptionId = shippingOption.id

    const bootstrapUser = await container.resolve(Modules.USER).createUsers({
      email: `sep-browser-bootstrap-${randomUUID()}@example.test`,
    })
    await link.create({
      [Modules.USER]: { user_id: bootstrapUser.id },
      [Modules.RBAC]: { rbac_role_id: "role_super_admin" },
    })
    bootstrapSuperAdminId = bootstrapUser.id

    // Ensure built Next.js Storefront exists (earlier dev-mode suites share apps/storefront/.next and clear BUILD_ID)
    const storefrontDir = path.resolve(process.cwd(), "../storefront")
    const storefrontBuildIdPath = path.join(storefrontDir, ".next/BUILD_ID")
    const storefrontEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: "production",
      MEDUSA_INTERNAL_URL: app.baseUrl,
      STRAPI_INTERNAL_URL: app.baseUrl,
      STRAPI_API_TOKEN: "",
      NEXT_PUBLIC_BASE_URL: storefrontOrigin,
      NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: publishableKey,
    }
    delete storefrontEnv.NODE_OPTIONS
    if (!existsSync(storefrontBuildIdPath)) {
      await new Promise<void>((resolve, reject) => {
        const buildProc = spawn("pnpm", ["--dir", storefrontDir, "build"], { stdio: "inherit", env: storefrontEnv })
        buildProc.once("error", reject)
        buildProc.once("exit", (code) => {
          if (code === 0) resolve()
          else reject(new Error(`Storefront build failed with exit code ${code}`))
        })
      })
    }

    // Start built Next.js Storefront against this isolated backend
    const port = await freePort()
    storefrontOrigin = `http://127.0.0.1:${port}`
    storefrontEnv.NEXT_PUBLIC_BASE_URL = storefrontOrigin
    prevStorefrontOrigin = process.env.STOREFRONT_PUBLIC_ORIGIN
    process.env.STOREFRONT_PUBLIC_ORIGIN = storefrontOrigin
    let storefrontStderr = ""
    storefrontProc = spawn(
      "pnpm",
      ["--dir", storefrontDir, "exec", "next", "start", "-p", String(port), "-H", "127.0.0.1"],
      {
        detached: true,
        stdio: ["ignore", "ignore", "pipe"],
        env: storefrontEnv,
      },
    )
    storefrontProc.stderr?.on("data", (chunk: Buffer) => {
      storefrontStderr += chunk.toString("utf8")
    })
    for (let attempt = 0; ; attempt++) {
      if (storefrontProc.exitCode !== null || attempt > 60) {
        throw new Error(`Built Storefront failed to start (code=${storefrontProc.exitCode}): ${storefrontStderr.slice(-1000)}`)
      }
      try {
        await fetch(`${storefrontOrigin}/payment-result`, { signal: AbortSignal.timeout(1500) })
        break
      } catch {
        await wait(250)
      }
    }

    const { chromium } = require(playwrightModule!)
    browser = await chromium.launch({ channel: "chrome" })
  })

  afterAll(async () => {
    await browser?.close()
    if (storefrontProc?.pid) {
      try {
        process.kill(-storefrontProc.pid, "SIGTERM")
      } catch {
        // Ignore already exited storefront process
      }
    }
    if (prevStorefrontOrigin === undefined) delete process.env.STOREFRONT_PUBLIC_ORIGIN
    else process.env.STOREFRONT_PUBLIC_ORIGIN = prevStorefrontOrigin
    await app?.shutdown()
  })

  it("displays hold reason, next check, disabled Fulfill items, +30/+60 release, legacy 24h hold, and wallet pass-through in built Admin (ORDER-21)", async () => {
    const admin = await createEmailPassSuperAdmin("order21")
    const heldOrder = await createVerifiedSepOrder(5)
    const releasedOrder = await createVerifiedSepOrder(120)
    const legacyOrder = await createVerifiedSepOrder(120)
    const walletOrder = await createPaidWalletOrder()

    // Advance releasedOrder to permitted (S -> S)
    const rVerifiedAt = releasedOrder.attempt.verified_at!
    const matchInquire = async (trx: string) => ({ trx, amount: AMOUNT, status: 1, state: 100, terminal: null })
    await reconcileSepFollowUp(app.container, releasedOrder.id, new Date(rVerifiedAt.getTime() + 30 * 60_000), matchInquire)
    await reconcileSepFollowUp(app.container, releasedOrder.id, new Date(rVerifiedAt.getTime() + 60 * 60_000), matchInquire)

    // Assign legacy 24h schedule (23h remaining)
    await assignLegacy24hSchedule(legacyOrder, 1)

    const { context, page } = await openAdminPage(admin)
    try {
      // 1. Newly verified +30/+60 order shows Held badge, hold reason, next check, disabled Fulfill items, and disabled create-fulfillment form
      await page.goto(`${app.baseUrl}/app/orders/${heldOrder.orderId}`, { waitUntil: "domcontentloaded" })
      await page.getByTestId("sep-fulfillment-hold-banner").waitFor({ state: "visible", timeout: 15_000 })
      expect(await page.getByTestId("sep-fulfillment-hold-badge").innerText()).toBe("Held")
      const holdReason = await page.getByTestId("sep-fulfillment-hold-reason").innerText()
      expect(holdReason.trim().length).toBeGreaterThan(0)
      expect(await page.getByTestId("sep-fulfillment-next-check").innerText()).toContain("Next check:")

      const card = unfulfilledCard(page)
      const menuBtn = card.locator('button[aria-haspopup="menu"]').first()
      await menuBtn.click()
      const fulfillItem = page.getByRole("menuitem", { name: /^Fulfill items$/i })
      await fulfillItem.waitFor({ state: "visible", timeout: 10_000 })
      expect(await fulfillItem.getAttribute("aria-disabled")).toBe("true")
      await page.keyboard.press("Escape")

      await page.goto(`${app.baseUrl}/app/orders/${heldOrder.orderId}/fulfillment?requires_shipping=false`, {
        waitUntil: "domcontentloaded",
      })
      await page.getByTestId("sep-create-fulfillment-hold-alert").waitFor({ state: "visible", timeout: 15_000 })
      expect(await page.getByTestId("sep-create-fulfillment-submit").isDisabled()).toBe(true)

      // 2. Legacy 24h held order also displays hold banner + next check with Fulfill items disabled
      await page.goto(`${app.baseUrl}/app/orders/${legacyOrder.orderId}`, { waitUntil: "domcontentloaded" })
      await page.getByTestId("sep-fulfillment-hold-banner").waitFor({ state: "visible", timeout: 15_000 })
      expect(await page.getByTestId("sep-fulfillment-hold-badge").innerText()).toBe("Held")
      expect(await page.getByTestId("sep-fulfillment-next-check").innerText()).toContain("Next check:")
      await unfulfilledCard(page).locator('button[aria-haspopup="menu"]').first().click()
      const legacyFulfill = page.getByRole("menuitem", { name: /^Fulfill items$/i })
      await legacyFulfill.waitFor({ state: "visible", timeout: 10_000 })
      expect(await legacyFulfill.getAttribute("aria-disabled")).toBe("true")
      await page.keyboard.press("Escape")

      // 3. Permitted +30/+60 order shows Permitted badge, no hold banner, enabled Fulfill items, and can open & create fulfillment
      await page.goto(`${app.baseUrl}/app/orders/${releasedOrder.orderId}`, { waitUntil: "domcontentloaded" })
      await page.getByTestId("sep-fulfillment-hold-badge").waitFor({ state: "visible", timeout: 15_000 })
      expect(await page.getByTestId("sep-fulfillment-hold-badge").innerText()).toBe("Permitted")
      expect(await page.getByTestId("sep-fulfillment-hold-banner").count()).toBe(0)
      await unfulfilledCard(page).locator('button[aria-haspopup="menu"]').first().click()
      const releasedFulfill = page.getByRole("menuitem", { name: /^Fulfill items$/i })
      await releasedFulfill.waitFor({ state: "visible", timeout: 10_000 })
      expect(await releasedFulfill.getAttribute("aria-disabled")).not.toBe("true")
      await releasedFulfill.click()
      await page.waitForURL(`**/orders/${releasedOrder.orderId}/fulfillment**`, { timeout: 15_000 })
      await page.waitForTimeout(500)
      expect(await page.getByTestId("sep-create-fulfillment-hold-alert").count()).toBe(0)

      // 4. Wallet-paid order shows no SEP hold banner and Fulfill items is enabled
      await page.goto(`${app.baseUrl}/app/orders/${walletOrder.orderId}`, { waitUntil: "domcontentloaded" })
      await unfulfilledCard(page).waitFor({ state: "visible", timeout: 15_000 })
      await page.waitForTimeout(500)
      expect(await page.getByTestId("sep-fulfillment-hold-banner").count()).toBe(0)
      expect(await page.getByTestId("sep-fulfillment-hold-badge").count()).toBe(0)
      await unfulfilledCard(page).locator('button[aria-haspopup="menu"]').first().click()
      const walletFulfill = page.getByRole("menuitem", { name: /^Fulfill items$/i })
      await walletFulfill.waitFor({ state: "visible", timeout: 10_000 })
      expect(await walletFulfill.getAttribute("aria-disabled")).not.toBe("true")
    } finally {
      await context.close()
    }
  })

  it("displays Unpaid outcome accurately across built Admin, SEP Payments, Storefront orders, and payment-result with zero refund or wallet credit (ORDER-24)", async () => {
    const admin = await createEmailPassSuperAdmin("order24")
    const unpaidOrder = await createVerifiedSepOrder(120)
    const refundSpy = jest.spyOn(SepPaymentProvider.prototype, "refundPayment")

    try {
      const verifiedAt = unpaidOrder.attempt.verified_at!
      await reconcileSepFollowUp(
        app.container,
        unpaidOrder.id,
        new Date(verifiedAt.getTime() + 30 * 60_000),
        async (trx) => ({ trx, amount: AMOUNT, status: 1, state: 100, terminal: null }),
      )
      await reconcileSepFollowUp(
        app.container,
        unpaidOrder.id,
        new Date(verifiedAt.getTime() + 60 * 60_000),
        async () => {
          throw new SepGatewayError("unknown", undefined, "timeout")
        },
      )

      expect(refundSpy).not.toHaveBeenCalled()
      expect(await unpaidOrder.storeCredit.listAccountTransactions({ account_id: unpaidOrder.wallet.id })).toHaveLength(0)
      const cancellations = app.container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
      expect(await cancellations.listOrderCancellations({ order_id: unpaidOrder.orderId })).toHaveLength(0)
      const attemptAfter = await unpaidOrder.admissions.retrieveCheckoutAdmission(unpaidOrder.id)
      expect(readSepFollowUpState(attemptAfter.follow_up_control)).toMatchObject({ outcome: "terminal_unpaid" })

      // 1. Built Admin Order detail & SEP Payments UI
      const { context: adminCtx, page: adminPage } = await openAdminPage(admin)
      const tracker = trackMutations(adminPage)
      try {
        await adminPage.goto(`${app.baseUrl}/app/orders/${unpaidOrder.orderId}`, { waitUntil: "networkidle" })
        await adminPage.getByTestId("order-payment-status-badge").waitFor({ state: "visible", timeout: 15_000 })
        expect(await adminPage.getByTestId("order-payment-status-badge").innerText()).toBe("Unpaid")
        expect(await adminPage.getByTestId("order-payments-section-status-badge").innerText()).toBe("Unpaid")
        await adminPage.getByTestId("payments-sep-unpaid-entry").waitFor({ state: "visible", timeout: 15_000 })
        const unpaidEntryText = await adminPage.getByTestId("payments-sep-unpaid-entry").innerText()
        expect(unpaidEntryText).toContain("Unpaid")
        expect(unpaidEntryText).toContain("Original capture preserved as historical evidence")
        const totalPaidText = await adminPage.getByTestId("order-payment-total-paid").innerText()
        expect(totalPaidText).toContain("0")
        expect(tracker.mutations).toHaveLength(0)

        // Ensure Payments menu has no active Refund item
        const payMenuTrigger = paymentsCard(adminPage).locator('button[aria-haspopup="menu"]').first()
        if ((await payMenuTrigger.count()) > 0) {
          await payMenuTrigger.click()
          await adminPage.waitForTimeout(200)
          expect(await adminPage.getByRole("menuitem", { name: /^Refund$/i }).count()).toBe(0)
          await adminPage.keyboard.press("Escape")
        }

        // Persists across reload with zero mutations
        tracker.clear()
        await adminPage.reload({ waitUntil: "networkidle" })
        await adminPage.getByTestId("order-payment-status-badge").waitFor({ state: "visible", timeout: 15_000 })
        expect(await adminPage.getByTestId("order-payment-status-badge").innerText()).toBe("Unpaid")
        expect(tracker.mutations).toHaveLength(0)

        // Admin SEP Payments list & detail show Unpaid and preserve evidence
        await adminPage.goto(
          `${app.baseUrl}/app/sep-payments?order_id=${encodeURIComponent(unpaidOrder.orderId)}&outcome=unpaid`,
          { waitUntil: "networkidle" },
        )
        await adminPage.getByText("Unpaid", { exact: true }).first().waitFor({ state: "visible", timeout: 15_000 })
        await adminPage.goto(`${app.baseUrl}/app/sep-payments/${encodeURIComponent(unpaidOrder.id)}`, {
          waitUntil: "networkidle",
        })
        await adminPage.getByText("Unpaid", { exact: true }).first().waitFor({ state: "visible", timeout: 15_000 })
        await adminPage.getByText(unpaidOrder.fixture.id).first().waitFor({ state: "visible", timeout: 10_000 })
      } finally {
        tracker.stop()
        await adminCtx.close()
      }

      // 2. Built Storefront /account/orders & /payment-result UI
      const storeCtx = await browser.newContext()
      try {
        await storeCtx.route("**/*", async (route: any) => {
          const req = route.request()
          const url = new URL(req.url())
          if (url.origin === storefrontOrigin && url.pathname.startsWith("/api/commerce/")) {
            const headers: Record<string, string> = {}
            for (const [k, v] of Object.entries(req.headers() as Record<string, string>)) {
              if (k.toLowerCase() !== "host") headers[k] = v
            }
            if (!headers.authorization && !headers.Authorization) {
              headers.authorization = `Bearer ${unpaidOrder.auth}`
            }
            if (!headers["x-publishable-api-key"]) {
              headers["x-publishable-api-key"] = publishableKey
            }
            const method = req.method()
            const postData = req.postDataBuffer()
            const upstream = await fetch(`${app.baseUrl}${url.pathname.slice("/api/commerce".length)}${url.search}`, {
              method,
              headers,
              body: method !== "GET" && method !== "HEAD" && postData ? postData : undefined,
            })
            const contentType = upstream.headers.get("content-type") ?? "application/json"
            return route.fulfill({
              status: upstream.status,
              headers: { "content-type": contentType },
              body: Buffer.from(await upstream.arrayBuffer()),
            })
          }
          return url.origin === storefrontOrigin ? route.continue() : route.abort()
        })
        await storeCtx.addCookies([{ name: "_medusa_jwt", value: unpaidOrder.auth, url: storefrontOrigin }])
        const storePage = await storeCtx.newPage()

        await storePage.goto(`${storefrontOrigin}/account/orders`, { waitUntil: "networkidle" })
        const card = storePage.getByTestId("order-card").first()
        await card.waitFor({ state: "visible", timeout: 15_000 })
        expect(await card.innerText()).toContain("لغوشده")
        expect(await card.getByTestId("order-payment-status-badge").innerText()).toBe("پرداخت نشده")
        expect(await card.innerText()).not.toContain("پرداخت‌شده")
        expect(await card.innerText()).not.toContain("پرداخت شده")

        await card.getByTestId("order-details-button").click()
        const dialog = storePage.getByRole("dialog")
        await dialog.waitFor({ state: "visible", timeout: 10_000 })
        expect(await dialog.getByTestId("order-payment-status").innerText()).toContain("پرداخت نشده")
        await dialog.getByTestId("order-payment-unpaid-notice").waitFor({ state: "visible", timeout: 10_000 })
        expect(await dialog.innerText()).not.toContain("پرداخت‌شده")
        expect(await dialog.innerText()).not.toContain("پرداخت شده")
        expect(await dialog.getByRole("button", { name: /لغو سفارش/ }).count()).toBe(0)

        await storePage.goto(
          `${storefrontOrigin}/payment-result?result_id=${encodeURIComponent(unpaidOrder.id)}`,
          { waitUntil: "networkidle" },
        )
        await storePage.getByRole("heading", { name: "پرداخت نشده" }).waitFor({ state: "visible", timeout: 15_000 })
        expect(await storePage.locator("body").innerText()).toContain("پرداخت نشده")
        expect(await storePage.locator("body").innerText()).not.toContain("پرداخت با موفقیت انجام شد")
      } finally {
        await storeCtx.close()
      }
    } finally {
      refundSpy.mockRestore()
    }
  })
})
