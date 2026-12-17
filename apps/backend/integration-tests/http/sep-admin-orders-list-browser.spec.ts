import { randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import path from "node:path"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import {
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

import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import { SepGatewayError } from "../../src/modules/payment-sep/jibimo-client"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { completeCartWithStoreCreditWorkflow } from "../../src/workflows/cart/complete-cart-with-store-credit"
import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { reconcileSepFollowUp } from "../../src/workflows/order/reconcile-sep-follow-up"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(240_000)

const AMOUNT = 50_000
const playwrightModule = process.env.SEP_STOREFRONT_PLAYWRIGHT_MODULE
const maybeDescribe = playwrightModule ? describe : describe.skip

maybeDescribe("Medusa Admin Orders list worklist and Order status in Chrome (ORDER-26, ORDER-27)", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let publishableKey: string
  let regionId: string
  let salesChannelId: string
  let salesChannelName: string
  let freeShippingOptionId: string
  let bootstrapSuperAdminId: string
  let browser: any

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
    const email = `orders-list-${label}-${suffix}@example.test`
    const password = `TestPass!${suffix}`
    const user = await app.container.resolve(Modules.USER).createUsers({ email })
    const link = app.container.resolve(ContainerRegistrationKeys.LINK)
    await link.create({
      [Modules.USER]: { user_id: user.id },
      [Modules.RBAC]: { rbac_role_id: "role_super_admin" },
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

  async function createVerifiedSepOrder(backdateMinutes = 5) {
    const { container } = app
    const email = `sep-list-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email,
      first_name: "SEP",
      last_name: "List",
      has_account: true,
    })
    const auth = customerToken(customer.id)
    const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
    await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })

    const cartService = container.resolve(Modules.CART)
    const cart = await cartService.createCarts({
      customer_id: customer.id,
      email,
      region_id: regionId,
      sales_channel_id: salesChannelId,
      currency_code: "irr",
      shipping_address: { address_1: "Tehran List St", country_code: "ir" },
      items: [{ title: "Orders List SEP Item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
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
      orderId: attempt.order_id!,
      displayId: order.display_id!,
      email,
    }
  }

  async function createPaidWalletOrder() {
    const { container } = app
    const email = `wallet-list-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email,
      first_name: "Wallet",
      last_name: "List",
      has_account: true,
    })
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
      items: [{ title: "Wallet List Item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
    })
    await cartService.addShippingMethods(cart.id, [
      { name: "Manual browser shipping", shipping_option_id: freeShippingOptionId, amount: 0 },
    ])
    const auth = customerToken(customer.id)
    const { quote_revision } = await (await storeFetch(`/store/carts/${cart.id}/refresh-pricing`, auth, {})).json()
    const { result: completed } = await completeCartWithStoreCreditWorkflow(container).run({
      input: { cart_id: cart.id, customer_id: customer.id, quote_revision },
    })
    const order = await container.resolve(Modules.ORDER).retrieveOrder(completed.order_id!)
    return { orderId: completed.order_id!, displayId: order.display_id!, email }
  }

  async function createNonSepOrder(label = "nonsep", channelId = salesChannelId) {
    const { container } = app
    const email = `${label}-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email,
      first_name: "NonSEP",
      last_name: label,
      has_account: true,
    })
    const order = await container.resolve(Modules.ORDER).createOrders({
      customer_id: customer.id,
      email,
      currency_code: "irr",
      region_id: regionId,
      sales_channel_id: channelId,
      items: [{ title: `Non-SEP ${label}`, quantity: 1, unit_price: AMOUNT }],
    })
    return { orderId: order.id, displayId: order.display_id!, email }
  }

  async function getColumnIndexMap(page: any) {
    const headers = await page.locator("table thead th").allInnerTexts()
    const map = new Map<string, number>()
    headers.forEach((text: string, idx: number) => {
      map.set(text.trim(), idx)
    })
    return map
  }

  function orderRowByDisplayId(page: any, displayId: number) {
    return page.locator("table tbody tr").filter({ hasText: `#${displayId}` }).first()
  }

  async function openOrderHeaderCancelMenuItem(page: any, displayId: number) {
    const heading = page.getByRole("heading", { name: new RegExp(`^#${displayId}$`) })
    await heading.waitFor({ state: "visible", timeout: 15_000 })
    const menuTrigger = page
      .locator("div.shadow-elevation-card-rest")
      .filter({ has: heading })
      .first()
      .locator('button[aria-haspopup="menu"]')
      .first()
    await menuTrigger.waitFor({ state: "visible", timeout: 10_000 })
    await menuTrigger.click()
    const cancelItem = page.getByRole("menuitem", { name: /^Cancel$/i })
    await cancelItem.waitFor({ state: "visible", timeout: 10_000 })
    return cancelItem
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
          name: `Orders List UI ${randomUUID()}`,
          currency_code: "irr",
          payment_providers: [SEP_PROVIDER_ID, "pp_system_default"],
        }],
      },
    })
    regionId = region.id
    salesChannelName = `Orders List SC ${randomUUID().slice(0, 8)}`
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({
      name: salesChannelName,
    })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: "Orders List UI key", type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token

    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `Orders List Loc ${randomUUID()}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: [salesChannelId] } })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `Orders List Profile ${randomUUID()}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `Orders List Set ${randomUUID()}`,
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
          name: `Orders List Zone ${randomUUID()}`,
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
      email: `orders-list-bootstrap-${randomUUID()}@example.test`,
    })
    await link.create({
      [Modules.USER]: { user_id: bootstrapUser.id },
      [Modules.RBAC]: { rbac_role_id: "role_super_admin" },
    })
    bootstrapSuperAdminId = bootstrapUser.id

    const { chromium } = require(playwrightModule!)
    browser = await chromium.launch({ channel: "chrome" })
  })

  afterAll(async () => {
    await browser?.close()
    await app?.shutdown()
  })

  it("hides the worklist by default with zero requests, preserves worklist API contract, and supports on-demand loading, errors, empty/short cursor continuation, and order links (ORDER-26)", async () => {
    const admin = await createEmailPassSuperAdmin("order26")
    const targetOrder = await createNonSepOrder("worklist-target")

    // Preserve worklist endpoint auth and validation contract
    const unauthRes = await fetch(`${app.baseUrl}/admin/sep-shipment-worklist`)
    expect(unauthRes.status).toBe(401)
    const badCursorRes = await fetch(`${app.baseUrl}/admin/sep-shipment-worklist?cursor=bad`, {
      headers: { Authorization: `Bearer ${admin.bearer}` },
    })
    expect(badCursorRes.status).toBe(400)
    const liveRes = await fetch(`${app.baseUrl}/admin/sep-shipment-worklist`, {
      headers: { Authorization: `Bearer ${admin.bearer}` },
    })
    expect(liveRes.status).toBe(200)
    const liveJson = await liveRes.json()
    expect(Array.isArray(liveJson.order_ids)).toBe(true)
    expect(liveJson.next_cursor === null || typeof liveJson.next_cursor === "string").toBe(true)

    // 1. Default view makes zero worklist requests and hides standalone heading/empty text; explicit open calls real backend endpoint
    const { context: liveCtx, page: livePage } = await openAdminPage(admin)
    const worklistRequests: string[] = []
    livePage.on("request", (req: any) => {
      if (req.url().includes("/admin/sep-shipment-worklist")) {
        worklistRequests.push(req.url())
      }
    })

    try {
      await livePage.goto(`${app.baseUrl}/app/orders`, { waitUntil: "networkidle" })
      await livePage.locator("table tbody tr").first().waitFor({ state: "visible", timeout: 15_000 })
      expect(worklistRequests).toHaveLength(0)
      expect(await livePage.getByText("SEP orders eligible for shipment").count()).toBe(0)
      expect(await livePage.getByText("No eligible SEP orders on this page.").count()).toBe(0)

      const openBtn = livePage.getByTestId("sep-shipment-worklist-open")
      await openBtn.waitFor({ state: "visible", timeout: 10_000 })

      const realWorklistPromise = livePage.waitForResponse(
        (res: any) => res.url().includes("/admin/sep-shipment-worklist") && res.request().method() === "GET",
      )
      await openBtn.click()
      const realWorklistRes = await realWorklistPromise
      expect(realWorklistRes.status()).toBe(200)
      expect(worklistRequests).toHaveLength(1)
      await livePage.getByTestId("sep-shipment-worklist-drawer").waitFor({ state: "visible", timeout: 10_000 })
      await livePage.getByRole("button", { name: "Close" }).click()
      await livePage.getByTestId("sep-shipment-worklist-drawer").waitFor({ state: "hidden", timeout: 10_000 })
    } finally {
      await liveCtx.close()
    }

    // 2. Deterministic UI states: loading, error + retry, empty without cursor, empty with continuation cursor, short page + cursor navigation, and order link
    const { context, page } = await openAdminPage(admin)
    let callIndex = 0
    const seenWorklistUrls: string[] = []
    await page.route("**/admin/sep-shipment-worklist*", async (route: any) => {
      seenWorklistUrls.push(route.request().url())
      callIndex += 1
      if (callIndex === 1) {
        // Delayed error to verify loading indicator then error alert + Retry
        await new Promise((r) => setTimeout(r, 350))
        return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) })
      }
      if (callIndex === 2) {
        // Retry succeeds with empty page AND continuation cursor
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ order_ids: [], next_cursor: "ckad_EMPTY_NEXT_1" }),
        })
      }
      if (callIndex === 3) {
        // Short page (1 order) with continuation cursor
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ order_ids: [targetOrder.orderId], next_cursor: "ckad_SHORT_NEXT_2" }),
        })
      }
      if (callIndex === 4) {
        // Final empty page without continuation cursor
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ order_ids: [], next_cursor: null }),
        })
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ order_ids: [targetOrder.orderId], next_cursor: "ckad_FIRST_RESET" }),
      })
    })

    try {
      await page.goto(`${app.baseUrl}/app/orders?offset=20`, { waitUntil: "networkidle" })
      expect(seenWorklistUrls).toHaveLength(0)

      await page.getByTestId("sep-shipment-worklist-open").click()
      await page.getByTestId("sep-shipment-worklist-loading").waitFor({ state: "visible", timeout: 10_000 })
      await page.getByTestId("sep-shipment-worklist-error").waitFor({ state: "visible", timeout: 10_000 })
      expect(await page.getByTestId("sep-shipment-worklist-error").innerText()).toContain("Shipment worklist could not be loaded.")

      // Retry -> empty page WITH continuation cursor still offers Next page
      await page.getByTestId("sep-shipment-worklist-retry").click()
      await page.getByTestId("sep-shipment-worklist-empty").waitFor({ state: "visible", timeout: 10_000 })
      const nextBtn = page.getByTestId("sep-shipment-worklist-next")
      await nextBtn.waitFor({ state: "visible", timeout: 10_000 })
      expect(await nextBtn.isDisabled()).toBe(false)

      // Next page -> short page with continuation cursor & First page button; table URL offset=20 stays untouched
      await nextBtn.click()
      await page.getByTestId("sep-shipment-worklist-list").waitFor({ state: "visible", timeout: 10_000 })
      expect(seenWorklistUrls[2]).toContain("cursor=ckad_EMPTY_NEXT_1")
      expect(page.url()).toContain("offset=20")
      await page.getByTestId("sep-shipment-worklist-first").waitFor({ state: "visible", timeout: 10_000 })
      await page.getByTestId("sep-shipment-worklist-next").waitFor({ state: "visible", timeout: 10_000 })

      // Next page -> empty final page with no Next page button
      await page.getByTestId("sep-shipment-worklist-next").click()
      await page.getByTestId("sep-shipment-worklist-empty").waitFor({ state: "visible", timeout: 10_000 })
      expect(seenWorklistUrls[3]).toContain("cursor=ckad_SHORT_NEXT_2")
      expect(await page.getByTestId("sep-shipment-worklist-next").count()).toBe(0)

      // First page -> resets cursor and shows order link; clicking link navigates to order details
      await page.getByTestId("sep-shipment-worklist-first").click()
      await page.getByTestId("sep-shipment-worklist-list").waitFor({ state: "visible", timeout: 10_000 })
      expect(seenWorklistUrls[4]).not.toContain("cursor=")
      const orderLink = page.getByTestId("sep-shipment-worklist-list").getByRole("link", { name: targetOrder.orderId })
      await orderLink.click()
      await page.waitForURL(`**/app/orders/${targetOrder.orderId}`, { timeout: 15_000 })
    } finally {
      await context.close()
    }
  })

  it("displays Order status independently alongside Payment/Fulfillment, preserves SEP Unpaid, refreshes without reload after cancellation, and preserves navigation/filtering/pagination (ORDER-27)", async () => {
    const admin = await createEmailPassSuperAdmin("order27")
    const activeNonSep = await createNonSepOrder("active-nonsep")
    const activeSep = await createVerifiedSepOrder(5)
    const activeWallet = await createPaidWalletOrder()
    const sepUnpaid = await createVerifiedSepOrder(120)

    // Create additional orders so pagination (PAGE_SIZE=20) spans at least 2 pages inside our test channel
    for (let i = 0; i < 18; i++) {
      await createNonSepOrder(`page-${i}`)
    }

    // Drive sepUnpaid to terminal unpaid via +30/+60 S -> F
    const verifiedAt = sepUnpaid.attempt.verified_at!
    await reconcileSepFollowUp(
      app.container,
      sepUnpaid.id,
      new Date(verifiedAt.getTime() + 30 * 60_000),
      async (trx) => ({ trx, amount: AMOUNT, status: 1, state: 100, terminal: null }),
    )
    await reconcileSepFollowUp(
      app.container,
      sepUnpaid.id,
      new Date(verifiedAt.getTime() + 60 * 60_000),
      async () => {
        throw new SepGatewayError("unknown", undefined, "timeout")
      },
    )

    const { context, page } = await openAdminPage(admin)
    const listRequests: string[] = []
    const detailRequests: string[] = []
    page.on("request", (req: any) => {
      if (req.method() !== "GET") return
      const url = new URL(req.url())
      if (url.pathname === "/admin/orders") listRequests.push(req.url())
      if (/^\/admin\/orders\/ord_/.test(url.pathname)) detailRequests.push(req.url())
    })

    try {
      // 1. Open /app/orders and verify columns, list request fields, zero per-order requests, and statuses
      await page.goto(`${app.baseUrl}/app/orders`, { waitUntil: "networkidle" })
      await page.locator("table tbody tr").first().waitFor({ state: "visible", timeout: 15_000 })

      expect(listRequests.length).toBeGreaterThan(0)
      expect(detailRequests).toHaveLength(0)
      const listUrl = new URL(listRequests[0])
      const requestedFields = (listUrl.searchParams.get("fields") || "").split(",")
      expect(requestedFields).toContain("status")
      expect(requestedFields).toContain("metadata")

      const colMap = await getColumnIndexMap(page)
      expect(colMap.has("Order status")).toBe(true)
      expect(colMap.has("Payment")).toBe(true)
      expect(colMap.has("Fulfillment")).toBe(true)
      const statusIdx = colMap.get("Order status")!
      const paymentIdx = colMap.get("Payment")!
      const fulfillmentIdx = colMap.get("Fulfillment")!
      expect(new Set([statusIdx, paymentIdx, fulfillmentIdx]).size).toBe(3)

      // 2. Verify active non-SEP order & SEP unpaid canceled order on page 2 (since 18 orders were created after them)
      // Use search/filter first to verify filtering & inspect exact rows cleanly
      const searchInput = page.getByPlaceholder("Search")
      await searchInput.fill(sepUnpaid.email)
      await page.waitForTimeout(500)
      const unpaidRow = orderRowByDisplayId(page, sepUnpaid.displayId)
      await unpaidRow.waitFor({ state: "visible", timeout: 15_000 })
      expect((await unpaidRow.locator("td").nth(statusIdx).innerText()).trim()).toBe("Canceled")
      expect((await unpaidRow.locator("td").nth(paymentIdx).innerText()).trim()).toBe("Unpaid")
      expect((await unpaidRow.locator("td").nth(fulfillmentIdx).innerText()).trim()).toBe("Not fulfilled")

      // Row navigation from Orders list -> Order Details & verify status agreement
      await unpaidRow.click()
      await page.waitForURL(`**/app/orders/${sepUnpaid.orderId}`, { timeout: 15_000 })
      await page.getByTestId("order-payment-status-badge").waitFor({ state: "visible", timeout: 15_000 })
      expect(await page.getByTestId("order-payment-status-badge").innerText()).toBe("Unpaid")
      expect(await page.getByText("Canceled", { exact: true }).first().isVisible()).toBe(true)

      // Return via SPA link (zero page reload) and verify active orders & pagination
      await page.evaluate(() => {
        ;(window as any).__spaSessionAlive = true
      })
      await page.locator('a[href="/app/orders"]').first().click()
      await page.waitForURL("**/app/orders", { timeout: 15_000 })
      expect(await page.evaluate(() => (window as any).__spaSessionAlive)).toBe(true)

      // Verify pagination (Page 1 -> Next -> Page 2 shows our earlier created orders with Order status)
      await page.locator("table tbody tr").first().waitFor({ state: "visible", timeout: 15_000 })
      const nextPageBtn = page.getByRole("button", { name: /^Next$/i })
      await nextPageBtn.waitFor({ state: "visible", timeout: 10_000 })
      await nextPageBtn.click()
      await page.waitForURL("**/app/orders?offset=20", { timeout: 15_000 })
      const activeNonSepRowP2 = orderRowByDisplayId(page, activeNonSep.displayId)
      await activeNonSepRowP2.waitFor({ state: "visible", timeout: 15_000 })
      expect((await activeNonSepRowP2.locator("td").nth(statusIdx).innerText()).trim()).toBe("Pending")

      // 3. Test sales channel filtering on /app/orders
      await page.locator('a[href="/app/orders"]').first().click()
      await page.waitForURL("**/app/orders", { timeout: 15_000 })
      const addFilterBtn = page.getByRole("button", { name: /Add filter/i })
      await addFilterBtn.click()
      await page.getByRole("menuitem", { name: /^Sales Channel$/i }).click()
      const channelOption = page
        .locator("[data-radix-popper-content-wrapper]")
        .getByText(salesChannelName, { exact: true })
        .last()
      await channelOption.waitFor({ state: "visible", timeout: 10_000 })
      await channelOption.click()
      await page.keyboard.press("Escape")
      await page.waitForURL("**/app/orders?sales_channel_id=*", { timeout: 10_000 })
      await page.locator("table tbody tr").first().waitFor({ state: "visible", timeout: 10_000 })

      // 4. Test list freshness WITHOUT manual reload after cancelling:
      //    (a) SEP paid order (custom SEP cancel-to-wallet)
      //    (b) Wallet-paid order (custom wallet cancel-to-wallet)
      //    (c) Non-SEP order (native cancel)
      const cases = [
        { label: "sep", orderId: activeSep.orderId, displayId: activeSep.displayId, email: activeSep.email, mode: "custom" as const },
        { label: "wallet", orderId: activeWallet.orderId, displayId: activeWallet.displayId, email: activeWallet.email, mode: "custom" as const },
        { label: "nonsep", orderId: activeNonSep.orderId, displayId: activeNonSep.displayId, email: activeNonSep.email, mode: "native" as const },
      ]

      for (const item of cases) {
        await page.goto(`${app.baseUrl}/app/orders?q=${encodeURIComponent(item.email)}`, { waitUntil: "networkidle" })
        const rowBefore = orderRowByDisplayId(page, item.displayId)
        await rowBefore.waitFor({ state: "visible", timeout: 15_000 })
        expect((await rowBefore.locator("td").nth(statusIdx).innerText()).trim()).toBe("Pending")

        await page.evaluate(() => {
          ;(window as any).__spaCancelCheck = true
        })

        // Click row to navigate to order details
        await rowBefore.click()
        await page.waitForURL(`**/app/orders/${item.orderId}`, { timeout: 15_000 })

        if (item.mode === "custom") {
          const eligDone = page.waitForResponse(
            (res: any) => res.url().includes(`/admin/orders/${item.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
          )
          await page.waitForTimeout(100)
          await eligDone.catch(() => {})
          const cancelBtn = await openOrderHeaderCancelMenuItem(page, item.displayId)
          await cancelBtn.click()
          const dialog = page.getByTestId("sep-cancel-dialog")
          await dialog.waitFor({ state: "visible", timeout: 10_000 })
          await page.getByTestId("sep-cancel-reason-input").fill(`Cancel ${item.label} for ORDER-27 freshness`)
          await page.getByTestId("sep-cancel-confirm-button").click()
          await dialog.waitFor({ state: "hidden", timeout: 15_000 })
        } else {
          const cancelBtn = await openOrderHeaderCancelMenuItem(page, item.displayId)
          await cancelBtn.click()
          const continueBtn = page.getByRole("button", { name: /^Continue$/i })
          await continueBtn.waitFor({ state: "visible", timeout: 10_000 })
          await continueBtn.click()
          await page.getByText("Canceled", { exact: true }).first().waitFor({ state: "visible", timeout: 15_000 })
        }

        // Return to Orders list via SPA back navigation without reload
        await page.goBack({ waitUntil: "domcontentloaded" })
        await page.waitForURL(`**/app/orders?q=*`, { timeout: 15_000 })
        expect(await page.evaluate(() => (window as any).__spaCancelCheck)).toBe(true)

        const rowAfter = orderRowByDisplayId(page, item.displayId)
        await rowAfter.waitFor({ state: "visible", timeout: 15_000 })
        await page.waitForFunction(
          ({ displayIdText, colIndex }: { displayIdText: string; colIndex: number }) => {
            const rows = Array.from(document.querySelectorAll("table tbody tr"))
            const target = rows.find((r) => r.textContent?.includes(displayIdText))
            if (!target) return false
            const cell = target.querySelectorAll("td")[colIndex]
            return cell?.textContent?.trim() === "Canceled"
          },
          { displayIdText: `#${item.displayId}`, colIndex: statusIdx },
          { timeout: 15_000 },
        )
        expect((await rowAfter.locator("td").nth(statusIdx).innerText()).trim()).toBe("Canceled")
      }
    } finally {
      await context.close()
    }

    // 5. Verify translated status labels & neutral fallback for missing/unknown statuses via isolated intercepted list response
    const { context: fallbackCtx, page: fallbackPage } = await openAdminPage(admin)
    await fallbackPage.route("**/admin/orders?*", async (route: any) => {
      const reqUrl = new URL(route.request().url())
      if (reqUrl.pathname !== "/admin/orders") return route.continue()
      const baseOrder = {
        created_at: new Date().toISOString(),
        email: "status-matrix@example.test",
        payment_status: "captured",
        fulfillment_status: "not_fulfilled",
        total: 10000,
        currency_code: "irr",
        customer: null,
        sales_channel: { id: salesChannelId, name: salesChannelName },
        payment_collections: [],
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          orders: [
            { ...baseOrder, id: "ord_m1", display_id: 9001, status: "completed" },
            { ...baseOrder, id: "ord_m2", display_id: 9002, status: "requires_action" },
            { ...baseOrder, id: "ord_m3", display_id: 9003, status: "custom_mystery_state" },
            { ...baseOrder, id: "ord_m4", display_id: 9004, status: null },
          ],
          count: 4,
          offset: 0,
          limit: 20,
        }),
      })
    })
    try {
      await fallbackPage.goto(`${app.baseUrl}/app/orders`, { waitUntil: "networkidle" })
      await fallbackPage.locator("table tbody tr").first().waitFor({ state: "visible", timeout: 15_000 })
      const colMap = await getColumnIndexMap(fallbackPage)
      const statusIdx = colMap.get("Order status")!
      expect((await orderRowByDisplayId(fallbackPage, 9001).locator("td").nth(statusIdx).innerText()).trim()).toBe("Completed")
      expect((await orderRowByDisplayId(fallbackPage, 9002).locator("td").nth(statusIdx).innerText()).trim()).toBe("Requires action")
      expect((await orderRowByDisplayId(fallbackPage, 9003).locator("td").nth(statusIdx).innerText()).trim()).toBe("custom_mystery_state")
      expect((await orderRowByDisplayId(fallbackPage, 9004).locator("td").nth(statusIdx).innerText()).trim()).toBe("-")
    } finally {
      await fallbackCtx.close()
    }
  })
})
