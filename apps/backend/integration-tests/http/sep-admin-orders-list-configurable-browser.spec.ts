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
import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { reconcileSepFollowUp } from "../../src/workflows/order/reconcile-sep-follow-up"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(240_000)

const AMOUNT = 50_000
const playwrightModule = process.env.SEP_STOREFRONT_PLAYWRIGHT_MODULE
const maybeDescribe = playwrightModule ? describe : describe.skip

maybeDescribe("Medusa Admin Configurable Orders table path in Chrome (ORDER-26, ORDER-27)", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let publishableKey: string
  let regionId: string
  let salesChannelId: string
  let salesChannelName: string
  let freeShippingOptionId: string
  let browser: any
  let prevViewConfigFlag: string | undefined

  function customerToken(id: string) {
    return generateJwtToken(
      { actor_id: id, actor_type: "customer", auth_identity_id: randomUUID() },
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
    const email = `orders-cfg-${label}-${suffix}@example.test`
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
      bearer: generateJwtToken(
        { actor_id: user.id, actor_type: "user", auth_identity_id: randomUUID(), app_metadata: { roles: ["role_super_admin"] } },
        { secret: "sep-test-jwt", expiresIn: "15m" },
      ),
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
    const email = `sep-cfg-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email,
      first_name: "SEP",
      last_name: "Cfg",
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
      shipping_address: { address_1: "Tehran Cfg St", country_code: "ir" },
      items: [{ title: "Configurable SEP Item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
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

  async function createNonSepOrder(label = "cfg-nonsep") {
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
      sales_channel_id: salesChannelId,
      items: [{ title: `Configurable Non-SEP ${label}`, quantity: 1, unit_price: AMOUNT }],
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
    prevViewConfigFlag = process.env.MEDUSA_FF_VIEW_CONFIGURATIONS
    process.env.MEDUSA_FF_VIEW_CONFIGURATIONS = "true"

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
          name: `Orders Cfg UI ${randomUUID()}`,
          currency_code: "irr",
          payment_providers: [SEP_PROVIDER_ID, "pp_system_default"],
        }],
      },
    })
    regionId = region.id
    salesChannelName = `Orders Cfg SC ${randomUUID().slice(0, 8)}`
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({
      name: salesChannelName,
    })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: "Orders Cfg UI key", type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token

    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `Orders Cfg Loc ${randomUUID()}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: [salesChannelId] } })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `Orders Cfg Profile ${randomUUID()}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `Orders Cfg Set ${randomUUID()}`,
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
          name: `Orders Cfg Zone ${randomUUID()}`,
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

    const { chromium } = require(playwrightModule!)
    browser = await chromium.launch({ channel: "chrome" })
  })

  afterAll(async () => {
    await browser?.close()
    await app?.shutdown()
    if (prevViewConfigFlag === undefined) delete process.env.MEDUSA_FF_VIEW_CONFIGURATIONS
    else process.env.MEDUSA_FF_VIEW_CONFIGURATIONS = prevViewConfigFlag
  })

  it("renders configurable Orders table with Order status column, requests status & metadata, preserves SEP Unpaid & worklist on demand, and refreshes after cancellation", async () => {
    const admin = await createEmailPassSuperAdmin("cfg-main")
    for (let i = 0; i < 21; i++) {
      await createNonSepOrder(`cfg-page-${i}`)
    }

    const activeNonSep = await createNonSepOrder("cfg-active")
    const activeSep = await createVerifiedSepOrder(5)
    const sepUnpaid = await createVerifiedSepOrder(120)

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
    const worklistRequests: string[] = []
    let sawColumnsEndpoint = false

    page.on("request", (req: any) => {
      if (req.method() !== "GET") return
      const url = new URL(req.url())
      if (url.pathname === "/admin/orders") listRequests.push(req.url())
      if (/^\/admin\/orders\/ord_/.test(url.pathname)) detailRequests.push(req.url())
      if (url.pathname === "/admin/sep-shipment-worklist") worklistRequests.push(req.url())
    })
    page.on("response", (res: any) => {
      const url = new URL(res.url())
      if (url.pathname === "/admin/views/orders/columns" && res.status() === 200) {
        sawColumnsEndpoint = true
      }
    })

    let createdViewId: string | null = null
    try {
      // 1. Default view on configurable path: zero worklist requests, Order status column visible, fields include status & metadata
      await page.goto(`${app.baseUrl}/app/orders`, { waitUntil: "networkidle" })
      await page.locator("table tbody tr").first().waitFor({ state: "visible", timeout: 15_000 })

      expect(sawColumnsEndpoint).toBe(true)
      expect(worklistRequests).toHaveLength(0)
      expect(detailRequests).toHaveLength(0)
      expect(await page.getByText("SEP orders eligible for shipment").count()).toBe(0)
      expect(await page.getByText("No eligible SEP orders on this page.").count()).toBe(0)

      const listUrl = new URL(listRequests[listRequests.length - 1])
      const requestedFields = (listUrl.searchParams.get("fields") || "").split(",")
      expect(requestedFields).toContain("status")
      expect(requestedFields).toContain("metadata")

      const colMap = await getColumnIndexMap(page)
      expect(colMap.has("Order status")).toBe(true)
      const statusIdx = colMap.get("Order status")!
      const paymentIdx = colMap.get("Payment Status") ?? colMap.get("Payment")!
      const fulfillmentIdx = colMap.get("Fulfillment Status") ?? colMap.get("Fulfillment")!
      expect(paymentIdx).toBeDefined()
      expect(fulfillmentIdx).toBeDefined()
      expect(new Set([statusIdx, paymentIdx, fulfillmentIdx]).size).toBe(3)

      // 2. Open worklist on demand from configurable view
      const worklistResPromise = page.waitForResponse(
        (res: any) => res.url().includes("/admin/sep-shipment-worklist") && res.request().method() === "GET",
      )
      await page.getByTestId("sep-shipment-worklist-open").click()
      expect((await worklistResPromise).status()).toBe(200)
      expect(worklistRequests).toHaveLength(1)
      await page.getByTestId("sep-shipment-worklist-drawer").waitFor({ state: "visible", timeout: 10_000 })
      await page.getByRole("button", { name: "Close" }).click()
      await page.getByTestId("sep-shipment-worklist-drawer").waitFor({ state: "hidden", timeout: 10_000 })

      // 3. Test pagination (Next page on configurable table)
      const nextBtn = page.getByRole("button", { name: /^Next$/i })
      await nextBtn.waitFor({ state: "visible", timeout: 10_000 })
      await nextBtn.click()
      await page.waitForURL("**/app/orders?o_offset=20", { timeout: 15_000 })
      await page.locator("table tbody tr").first().waitFor({ state: "visible", timeout: 15_000 })

      // 4. Filter by search box to locate SEP unpaid canceled order -> verify Canceled + Unpaid -> row click -> verify Order Details
      const searchInput = page.getByPlaceholder("Search")
      await searchInput.fill(sepUnpaid.email)
      const unpaidRow = orderRowByDisplayId(page, sepUnpaid.displayId)
      await unpaidRow.waitFor({ state: "visible", timeout: 15_000 })
      expect((await unpaidRow.locator("td").nth(statusIdx).innerText()).trim()).toBe("Canceled")
      expect((await unpaidRow.locator("td").nth(paymentIdx).innerText()).trim()).toBe("Unpaid")

      await unpaidRow.click()
      await page.waitForURL(`**/app/orders/${sepUnpaid.orderId}`, { timeout: 15_000 })
      await page.getByTestId("order-payment-status-badge").waitFor({ state: "visible", timeout: 15_000 })
      expect(await page.getByTestId("order-payment-status-badge").innerText()).toBe("Unpaid")
      expect(await page.getByText("Canceled", { exact: true }).first().isVisible()).toBe(true)

      // 5. Verify active non-SEP shows Pending via search box
      await page.locator('a[href="/app/orders"]').first().click()
      await page.waitForURL("**/app/orders", { timeout: 15_000 })
      await page.locator("table tbody tr").first().waitFor({ state: "visible", timeout: 15_000 })
      await page.getByPlaceholder("Search").fill(activeNonSep.email)
      const activeNonSepRow = orderRowByDisplayId(page, activeNonSep.displayId)
      await activeNonSepRow.waitFor({ state: "visible", timeout: 15_000 })
      expect((await activeNonSepRow.locator("td").nth(statusIdx).innerText()).trim()).toBe("Pending")

      // 6. Activate a view sorted newest-first so returning via SPA link after cancellation shows activeSep on page 1 without reload
      const createViewRes = await fetch(`${app.baseUrl}/admin/views/orders/configurations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${admin.bearer}`,
        },
        body: JSON.stringify({
          name: `Newest-${randomUUID().slice(0, 8)}`,
          set_active: true,
          configuration: {
            visible_columns: [
              "display_id",
              "created_at",
              "customer_display",
              "sales_channel.name",
              "status",
              "fulfillment_status",
              "payment_status",
              "total",
              "country",
            ],
            column_order: [
              "display_id",
              "created_at",
              "customer_display",
              "sales_channel.name",
              "status",
              "fulfillment_status",
              "payment_status",
              "total",
              "country",
            ],
            filters: {},
            sorting: { id: "created_at", desc: true },
            search: "",
          },
        }),
      })
      expect(createViewRes.status).toBe(200)
      const createdViewJson = (await createViewRes.json()) as { view_configuration: { id: string } }
      createdViewId = createdViewJson.view_configuration.id

      await page.goto(`${app.baseUrl}/app/orders`, { waitUntil: "networkidle" })
      const activeSepRow = orderRowByDisplayId(page, activeSep.displayId)
      await activeSepRow.waitFor({ state: "visible", timeout: 15_000 })
      const sortedColMap = await getColumnIndexMap(page)
      const sortedStatusIdx = sortedColMap.get("Order status")!
      expect((await activeSepRow.locator("td").nth(sortedStatusIdx).innerText()).trim()).toBe("Pending")

      await page.evaluate(() => {
        ;(window as any).__spaCfgAlive = true
      })
      await activeSepRow.click()
      await page.waitForURL(`**/app/orders/${activeSep.orderId}`, { timeout: 15_000 })

      const cancelBtn = await openOrderHeaderCancelMenuItem(page, activeSep.displayId)
      await cancelBtn.click()
      const dialog = page.getByTestId("sep-cancel-dialog")
      await dialog.waitFor({ state: "visible", timeout: 10_000 })
      await page.getByTestId("sep-cancel-reason-input").fill("Configurable table freshness check")
      await page.getByTestId("sep-cancel-confirm-button").click()
      await dialog.waitFor({ state: "hidden", timeout: 15_000 })

      await page.locator('a[href="/app/orders"]').first().click()
      await page.waitForURL("**/app/orders*", { timeout: 15_000 })
      expect(await page.evaluate(() => (window as any).__spaCfgAlive)).toBe(true)

      await page.waitForFunction(
        ({ displayIdText, colIndex }: { displayIdText: string; colIndex: number }) => {
          const rows = Array.from(document.querySelectorAll("table tbody tr"))
          const target = rows.find((r) => r.textContent?.includes(displayIdText))
          if (!target) return false
          const cell = target.querySelectorAll("td")[colIndex]
          return cell?.textContent?.trim() === "Canceled"
        },
        { displayIdText: `#${activeSep.displayId}`, colIndex: sortedStatusIdx },
        { timeout: 15_000 },
      )
      expect((await orderRowByDisplayId(page, activeSep.displayId).locator("td").nth(sortedStatusIdx).innerText()).trim()).toBe("Canceled")
    } finally {
      if (createdViewId) {
        await fetch(`${app.baseUrl}/admin/views/orders/configurations/${createdViewId}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${admin.bearer}` },
        }).catch(() => {})
      }
      await context.close()
    }

    // 6. Verify neutral fallback for missing/unknown statuses on configurable path
    const { context: fallbackCtx, page: fallbackPage } = await openAdminPage(admin)
    await fallbackPage.route("**/admin/orders?*", async (route: any) => {
      const reqUrl = new URL(route.request().url())
      if (reqUrl.pathname !== "/admin/orders") return route.continue()
      const baseOrder = {
        created_at: new Date().toISOString(),
        email: "cfg-fallback@example.test",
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
            { ...baseOrder, id: "ord_cfg_1", display_id: 9101, status: "custom_unknown_cfg" },
            { ...baseOrder, id: "ord_cfg_2", display_id: 9102, status: null },
          ],
          count: 2,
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
      expect((await orderRowByDisplayId(fallbackPage, 9101).locator("td").nth(statusIdx).innerText()).trim()).toBe("custom_unknown_cfg")
      expect((await orderRowByDisplayId(fallbackPage, 9102).locator("td").nth(statusIdx).innerText()).trim()).toBe("-")
    } finally {
      await fallbackCtx.close()
    }
  })
})
