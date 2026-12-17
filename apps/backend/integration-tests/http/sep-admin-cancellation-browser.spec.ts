import { randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import path from "node:path"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import {
  assignUserRolesWorkflow,
  createApiKeysWorkflow,
  createRbacRolesWorkflow,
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
import SepPaymentProvider from "../../src/modules/payment-sep/provider"
import { ORDER_CANCELLATION_SEP_POLICY_KEY } from "../../src/policies/order-cancellation-sep"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(240_000)

const AMOUNT = 50_000
const playwrightModule = process.env.SEP_STOREFRONT_PLAYWRIGHT_MODULE
const describeBrowser = playwrightModule ? describe : describe.skip

describeBrowser("Built production-mode Medusa Admin Chrome verification (ORDER-17)", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let browser: any
  let publishableKey: string
  let regionId: string
  let salesChannelId: string
  let freeShippingOptionId: string
  let bootstrapSuperAdminId: string

  function customerToken(customerId: string) {
    return generateJwtToken(
      {
        actor_id: customerId,
        actor_type: "customer",
        auth_identity_id: randomUUID(),
      },
      { secret: "sep-test-jwt", expiresIn: "15m" },
    )
  }

  async function policyIdsForKeys(keys: string[]) {
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "rbac_policy",
      fields: ["id", "key"],
      filters: { key: keys },
    })
    return new Map<string, string>(data.map((p: { id: string; key: string }) => [p.key, p.id]))
  }

  async function createRoleWithPolicies(name: string, policyKeys: string[]) {
    const ids = await policyIdsForKeys(policyKeys)
    const missing = policyKeys.filter((key) => !ids.has(key))
    if (missing.length) throw new Error(`Missing RBAC policies: ${missing.join(", ")}`)
    const { result } = await createRbacRolesWorkflow(app.container).run({
      input: {
        roles: [
          {
            name,
            description: `Browser role ${name}`,
            policy_ids: policyKeys.map((key) => ids.get(key)!),
          },
        ],
      },
    })
    return result[0]
  }

  async function createEmailPassAdminSession(roleIds: string[], label: string) {
    const suffix = randomUUID()
    const email = `sep-admin-ui-${label}-${suffix}@example.test`
    const password = `TestPass!${suffix}`
    const user = await app.container.resolve(Modules.USER).createUsers({ email })
    if (roleIds.length) {
      await assignUserRolesWorkflow(app.container).run({
        input: { user_id: user.id, role_ids: roleIds, actor_id: bootstrapSuperAdminId },
      })
    }
    const authService = app.container.resolve(Modules.AUTH)
    const { authIdentity, error } = await authService.register("emailpass", {
      actor_type: "user",
      body: { email, password },
    })
    if (error || !authIdentity) throw new Error(error || "Failed to register emailpass admin")
    await authService.updateAuthIdentities({
      id: authIdentity.id,
      app_metadata: { user_id: user.id },
    })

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
    if (!rawCookie) throw new Error("Expected session cookie from POST /auth/session")
    const cookiePair = rawCookie.split(";")[0]
    const eqIdx = cookiePair.indexOf("=")
    return {
      id: user.id,
      email,
      cookie: cookiePair,
      cookieName: cookiePair.slice(0, eqIdx),
      cookieValue: cookiePair.slice(eqIdx + 1),
    }
  }

  function sessionFetch(pathUrl: string, cookie: string, init: RequestInit = {}) {
    return fetch(`${app.baseUrl}${pathUrl}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        ...(init.headers ?? {}),
      },
    })
  }

  function storeFetch(pathUrl: string, auth: string, body?: Record<string, unknown>) {
    return fetch(`${app.baseUrl}${pathUrl}`, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": publishableKey,
        Authorization: `Bearer ${auth}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  }

  async function openAdminContext(admin: Awaited<ReturnType<typeof createEmailPassAdminSession>>) {
    const context = await browser.newContext()
    const base = new URL(app.baseUrl)
    await context.addCookies([
      {
        name: admin.cookieName,
        value: admin.cookieValue,
        domain: base.hostname,
        path: "/",
      },
    ])
    const page = await context.newPage()
    return { context, page }
  }

  async function openOrderHeaderMenu(page: any, displayId: number | string) {
    const heading = page.getByRole("heading", { name: `#${displayId}` })
    await heading.waitFor({ state: "visible", timeout: 20_000 })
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
    const adminRouter = await serve({
      outDir: adminOutDir,
      path: "/app",
    })

    app = await startSepTestApp((expressApp) => {
      expressApp.use("/app", adminRouter)
    })

    const { container } = app
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: {
        regions: [{
          name: `SEP Browser Admin ${randomUUID()}`,
          currency_code: "irr",
          payment_providers: [SEP_PROVIDER_ID, "pp_system_default"],
        }],
      },
    })
    regionId = region.id
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({
      name: `SEP Browser Admin ${randomUUID()}`,
    })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: "SEP Browser Admin key", type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token
    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `SEP Browser Loc ${randomUUID()}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: location.id, add: [salesChannelId] },
    })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `SEP Browser Profile ${randomUUID()}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `SEP Browser Set ${randomUUID()}`, type: "shipping",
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
          name: `SEP Browser Zone ${randomUUID()}`,
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [{ type: "country", country_code: "ir" }],
        }],
      },
    })
    const { result: [shippingOption] } = await createShippingOptionsWorkflow(container).run({
      input: [{
        name: "Manual browser test shipping",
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

    const { chromium } = require(playwrightModule!)
    browser = await chromium.launch({ channel: "chrome" })
  })

  afterAll(async () => {
    await browser?.close()
    await app?.shutdown()
  })

  async function paidSep() {
    const { container } = app
    const email = `sep-browser-cust-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email,
      first_name: "Browser",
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
      shipping_address: { address_1: "Test address", country_code: "ir" },
      items: [{ title: "SEP browser item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
    })
    await cartService.addShippingMethods(cart.id, [{
      name: "Manual browser test shipping",
      shipping_option_id: freeShippingOptionId,
      amount: 0,
    }])

    const refresh = await storeFetch(`/store/carts/${cart.id}/refresh-pricing`, auth, {})
    expect(refresh.status).toBe(200)
    const { quote_revision } = await refresh.json()
    const initiation = await storeFetch(`/store/carts/${cart.id}/sep-payment`, auth, { quote_revision })
    expect(initiation.status).toBe(200)
    const { result_id: id, payment_url: link } = await initiation.json()
    const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
    expect(payment.status).toBe(303)

    const callback = await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })
    expect(callback.status).toBe(302)

    const admissions = checkoutAdmissions(container)
    const [fixture] = await admissions.listSepGatewayFixtures({ attempt_id: id })
    await reconcileFixtureSep(container, id, new Date(fixture.paid_at!.getTime() + 60_000))
    const attempt = await admissions.retrieveCheckoutAdmission(id)
    expect(attempt.status).toBe("applied")

    const orderId = attempt.order_id!
    const orders = container.resolve(Modules.ORDER)
    const order = await orders.retrieveOrder(orderId, { relations: ["items"] })
    return {
      orderId,
      displayId: order.display_id!,
      customer,
      wallet,
      orders,
      payments: container.resolve(Modules.PAYMENT),
      storeCredit,
      ledger: () => storeCredit.listAccountTransactions({ account_id: wallet.id }),
      balance: async () => Number((await storeCredit.retrieveAccountStats({ account_id: wallet.id })).balance),
    }
  }

  async function nonSepManualOrder() {
    const { container } = app
    const email = `nonsep-browser-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
    const order = await container.resolve(Modules.ORDER).createOrders({
      customer_id: customer.id,
      email,
      currency_code: "irr",
      region_id: regionId,
      sales_channel_id: salesChannelId,
      items: [{ title: "Non-SEP browser item", quantity: 1, unit_price: AMOUNT }],
    })
    return { orderId: order.id, displayId: order.display_id! }
  }

  it("cancels an eligible SEP order via the existing Cancel action, reopens completed result read-only with zero POSTs, and preserves native non-SEP cancel", async () => {
    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa-main")
    const fixture = await paidSep()
    const nonSep = await nonSepManualOrder()
    const { context, page } = await openAdminContext(superAdmin)

    const sepPostRequests: string[] = []
    page.on("request", (req: any) => {
      if (req.method() === "POST" && req.url().includes("/cancel-to-wallet")) {
        sepPostRequests.push(req.url())
      }
    })

    const providerRefundSpy = jest.spyOn(SepPaymentProvider.prototype, "refundPayment")
    const paymentRefundSpy = jest.spyOn(fixture.payments, "refundPayment")

    try {
      // 1. Super Admin opens SEP order -> clicks existing Cancel action -> confirms wallet cancellation
      const initialEligPromise = page.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${fixture.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page.goto(`${app.baseUrl}/app/orders/${fixture.orderId}`, { waitUntil: "domcontentloaded" })
      await initialEligPromise
      const cancelItem = await openOrderHeaderMenu(page, fixture.displayId)
      expect(await cancelItem.getAttribute("aria-disabled")).not.toBe("true")
      await cancelItem.click()

      const dialog = page.getByTestId("sep-cancel-dialog")
      await dialog.waitFor({ state: "visible", timeout: 10_000 })
      expect(await page.getByTestId("sep-cancel-state").innerText()).toContain("Eligible for wallet cancellation")
      expect(await page.getByTestId("sep-cancel-refund-amount").innerText()).toContain("50,000 IRR")
      expect(await page.getByTestId("sep-cancel-destination").innerText()).toContain(fixture.wallet.id)
      expect(await page.getByTestId("sep-cancel-resume-button").count()).toBe(0)

      await page.getByTestId("sep-cancel-reason-input").fill("Browser SEP cancellation reason")
      await page.getByTestId("sep-cancel-confirm-button").click()
      await dialog.waitFor({ state: "hidden", timeout: 15_000 })

      expect(sepPostRequests).toHaveLength(1)
      expect(providerRefundSpy).not.toHaveBeenCalled()
      expect(paymentRefundSpy).not.toHaveBeenCalled()
      expect((await fixture.orders.retrieveOrder(fixture.orderId)).status).toBe("canceled")
      expect(await fixture.balance()).toBe(AMOUNT)
      const ledgerAfterCancel = await fixture.ledger()
      expect(ledgerAfterCancel).toHaveLength(1)
      expect(ledgerAfterCancel[0]).toMatchObject({
        type: "credit",
        reference: "order_cancellation",
        reference_id: `order_cancellation_refund:${fixture.orderId}`,
      })

      // 2. Reopen the SAME Cancel action after completion -> read-only mode, zero submission controls, zero POSTs
      const postCountBeforeReopen = sepPostRequests.length
      const reopenEligPromise = page.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${fixture.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page.reload({ waitUntil: "domcontentloaded" })
      await reopenEligPromise
      const reopenCancelItem = await openOrderHeaderMenu(page, fixture.displayId)
      expect(await reopenCancelItem.getAttribute("aria-disabled")).not.toBe("true")
      await reopenCancelItem.click()

      await dialog.waitFor({ state: "visible", timeout: 10_000 })
      await page.getByTestId("sep-cancel-readonly-result").waitFor({ state: "visible", timeout: 10_000 })
      expect(await page.getByTestId("sep-cancel-state").innerText()).toContain("Completed (Read-only)")
      expect(await page.getByTestId("sep-cancel-refund-amount").innerText()).toContain("50,000 IRR")
      expect(await page.getByTestId("sep-cancel-audit").innerText()).toContain(`admin:${superAdmin.id}`)
      expect(await page.getByTestId("sep-cancel-audit").innerText()).toContain("Browser SEP cancellation reason")
      expect(await page.getByTestId("sep-cancel-confirm-button").count()).toBe(0)
      expect(await page.getByTestId("sep-cancel-resume-button").count()).toBe(0)
      expect(await page.getByTestId("sep-cancel-disabled-submit").count()).toBe(0)
      expect(await page.getByTestId("sep-cancel-reason-input").count()).toBe(0)
      expect(await page.getByTestId("sep-cancel-close-button").count()).toBe(1)
      await page.getByTestId("sep-cancel-close-button").click()
      await dialog.waitFor({ state: "hidden", timeout: 10_000 })
      expect(sepPostRequests).toHaveLength(postCountBeforeReopen)
      expect(await fixture.balance()).toBe(AMOUNT)

      // 3. Non-SEP order regression -> native Cancel order experience preserved with zero cancel-to-wallet calls
      const sepUrlsForNonSep: string[] = []
      page.on("request", (req: any) => {
        if (req.url().includes(`/orders/${nonSep.orderId}/cancel-to-wallet`)) {
          sepUrlsForNonSep.push(req.url())
        }
      })
      await page.goto(`${app.baseUrl}/app/orders/${nonSep.orderId}`, { waitUntil: "domcontentloaded" })
      const nonSepCancelItem = await openOrderHeaderMenu(page, nonSep.displayId)
      await nonSepCancelItem.click()
      expect(await page.getByTestId("sep-cancel-dialog").count()).toBe(0)
      const continueBtn = page.getByRole("button", { name: /^Continue$/i })
      await continueBtn.waitFor({ state: "visible", timeout: 10_000 })
      await continueBtn.click()
      await page.getByText(/canceled/i).first().waitFor({ state: "visible", timeout: 15_000 })
      expect((await app.container.resolve(Modules.ORDER).retrieveOrder(nonSep.orderId)).status).toBe("canceled")
      expect(sepUrlsForNonSep).toHaveLength(0)
    } finally {
      providerRefundSpy.mockRestore()
      paymentRefundSpy.mockRestore()
      await context.close()
    }
  })

  it("enforces grant/revoke in the browser UI and denies admins missing order:read", async () => {
    const policyMap = await policyIdsForKeys([ORDER_CANCELLATION_SEP_POLICY_KEY])
    const sepPolicyId = policyMap.get(ORDER_CANCELLATION_SEP_POLICY_KEY)!
    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa-rbac-ui")
    const toggleRole = await createRoleWithPolicies(`BrowserToggle-${randomUUID()}`, ["order:read"])
    const noOrderReadRole = await createRoleWithPolicies(`BrowserNoRead-${randomUUID()}`, [ORDER_CANCELLATION_SEP_POLICY_KEY])
    const toggleAdmin = await createEmailPassAdminSession([toggleRole.id], "toggle-ui")
    const noOrderReadAdmin = await createEmailPassAdminSession([noOrderReadRole.id], "noread-ui")

    const fixture = await paidSep()

    // 1. Toggle admin starts without SEP cancel policy -> Cancel action disabled
    const { context: ctx1, page: page1 } = await openAdminContext(toggleAdmin)
    try {
      const deniedEligPromise = page1.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${fixture.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page1.goto(`${app.baseUrl}/app/orders/${fixture.orderId}`, { waitUntil: "domcontentloaded" })
      await deniedEligPromise
      const cancelDisabledItem = await openOrderHeaderMenu(page1, fixture.displayId)
      expect(await cancelDisabledItem.getAttribute("aria-disabled")).toBe("true")

      // Grant policy -> reload -> Cancel action enabled and opens wallet dialog
      expect((await sessionFetch(`/admin/rbac/roles/${toggleRole.id}/policies`, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ policies: [sepPolicyId] }),
      })).status).toBe(200)

      const grantedEligPromise = page1.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${fixture.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page1.reload({ waitUntil: "domcontentloaded" })
      await grantedEligPromise
      const cancelEnabledItem = await openOrderHeaderMenu(page1, fixture.displayId)
      expect(await cancelEnabledItem.getAttribute("aria-disabled")).not.toBe("true")
      await cancelEnabledItem.click()
      await page1.getByTestId("sep-cancel-dialog").waitFor({ state: "visible", timeout: 10_000 })
      expect(await page1.getByTestId("sep-cancel-state").innerText()).toContain("Eligible for wallet cancellation")
      await page1.getByTestId("sep-cancel-close-button").click()
      await page1.getByTestId("sep-cancel-dialog").waitFor({ state: "hidden", timeout: 10_000 })

      // Revoke policy -> reload -> Cancel action disabled again
      expect((await sessionFetch(
        `/admin/rbac/roles/${toggleRole.id}/policies/${sepPolicyId}`,
        superAdmin.cookie,
        { method: "DELETE" },
      )).status).toBe(200)

      const revokedEligPromise = page1.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${fixture.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page1.reload({ waitUntil: "domcontentloaded" })
      await revokedEligPromise
      const cancelRevokedItem = await openOrderHeaderMenu(page1, fixture.displayId)
      expect(await cancelRevokedItem.getAttribute("aria-disabled")).toBe("true")
    } finally {
      await ctx1.close()
    }

    // 2. Admin missing order:read gets 403 on both order read and eligibility endpoint in browser context
    const { context: ctx2, page: page2 } = await openAdminContext(noOrderReadAdmin)
    try {
      const deniedStatuses: number[] = []
      page2.on("response", (res: any) => {
        if (res.url().includes(`/admin/orders/${fixture.orderId}`)) {
          deniedStatuses.push(res.status())
        }
      })
      await page2.goto(`${app.baseUrl}/app/orders/${fixture.orderId}`, { waitUntil: "networkidle" })
      expect(deniedStatuses.some((s) => s === 403)).toBe(true)
      expect(await page2.getByTestId("sep-cancel-dialog").count()).toBe(0)
    } finally {
      await ctx2.close()
    }
  })

  it("supports recovery via Resume settlement preserving original actor/reason and renders review-required and unavailable states safely", async () => {
    const adminRole = await createRoleWithPolicies(`BrowserRecover-${randomUUID()}`, [
      "order:read",
      ORDER_CANCELLATION_SEP_POLICY_KEY,
    ])
    const adminA = await createEmailPassAdminSession([adminRole.id], "rec-a-ui")
    const adminB = await createEmailPassAdminSession([adminRole.id], "rec-b-ui")

    // 1. Recoverable settlement: Admin A writes credit then cancel fails -> Admin B resumes via UI
    const recoverable = await paidSep()
    const cancelSpy = jest.spyOn(recoverable.orders, "cancel").mockRejectedValueOnce(new Error("Simulated browser cancel crash"))
    try {
      await sessionFetch(`/admin/orders/${recoverable.orderId}/cancel-to-wallet`, adminA.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Admin A original reason" }),
      })
    } finally {
      cancelSpy.mockRestore()
    }
    expect(await recoverable.balance()).toBe(AMOUNT)

    // 2. Review-required order: failed before ledger write
    const reviewOrder = await paidSep()
    const creditFailSpy = jest.spyOn(reviewOrder.storeCredit, "creditAccounts").mockRejectedValueOnce(new Error("Simulated pre-ledger fail"))
    try {
      await sessionFetch(`/admin/orders/${reviewOrder.orderId}/cancel-to-wallet`, adminA.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Failed pre-credit" }),
      })
    } finally {
      creditFailSpy.mockRestore()
    }

    // 3. Unavailable SEP order: fulfilled order
    const fulfilledOrder = await paidSep()
    const loadedFulfilled = await fulfilledOrder.orders.retrieveOrder(fulfilledOrder.orderId, { relations: ["items"] })
    await fulfilledOrder.orders.registerFulfillment({
      order_id: fulfilledOrder.orderId,
      items: [{ id: loadedFulfilled.items![0].id, quantity: 1 }],
    })

    const { context, page } = await openAdminContext(adminB)
    const providerRefundSpy = jest.spyOn(SepPaymentProvider.prototype, "refundPayment")
    const postUrls: string[] = []
    page.on("request", (req: any) => {
      if (req.method() === "POST" && req.url().includes("/cancel-to-wallet")) {
        postUrls.push(req.url())
      }
    })

    try {
      // Recoverable -> Admin B clicks Resume settlement -> preserves Admin A & reason, no duplicate credit, no gateway refund
      const recEligPromise = page.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${recoverable.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page.goto(`${app.baseUrl}/app/orders/${recoverable.orderId}`, { waitUntil: "domcontentloaded" })
      await recEligPromise
      const recMenu = await openOrderHeaderMenu(page, recoverable.displayId)
      await recMenu.click()
      const dialog = page.getByTestId("sep-cancel-dialog")
      await dialog.waitFor({ state: "visible", timeout: 10_000 })
      expect(await page.getByTestId("sep-cancel-state").innerText()).toContain("Recoverable settlement")
      expect(await page.getByTestId("sep-cancel-audit").innerText()).toContain(`admin:${adminA.id}`)
      expect(await page.getByTestId("sep-cancel-audit").innerText()).toContain("Admin A original reason")
      expect(await page.getByTestId("sep-cancel-confirm-button").count()).toBe(0)
      await page.getByTestId("sep-cancel-resume-button").click()
      await dialog.waitFor({ state: "hidden", timeout: 15_000 })

      expect(await recoverable.balance()).toBe(AMOUNT)
      expect(await recoverable.ledger()).toHaveLength(1)
      expect((await recoverable.orders.retrieveOrder(recoverable.orderId)).status).toBe("canceled")
      expect(providerRefundSpy).not.toHaveBeenCalled()

      // Reopen recovered order -> read-only completed result with original Admin A attribution and zero POSTs
      const postsAfterResume = postUrls.length
      const recReopenEligPromise = page.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${recoverable.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page.reload({ waitUntil: "domcontentloaded" })
      await recReopenEligPromise
      const recReopen = await openOrderHeaderMenu(page, recoverable.displayId)
      await recReopen.click()
      await dialog.waitFor({ state: "visible", timeout: 10_000 })
      await page.getByTestId("sep-cancel-readonly-result").waitFor({ state: "visible", timeout: 10_000 })
      expect(await page.getByTestId("sep-cancel-audit").innerText()).toContain(`admin:${adminA.id}`)
      expect(await page.getByTestId("sep-cancel-audit").innerText()).toContain("Admin A original reason")
      expect(await page.getByTestId("sep-cancel-resume-button").count()).toBe(0)
      expect(await page.getByTestId("sep-cancel-confirm-button").count()).toBe(0)
      expect(postUrls).toHaveLength(postsAfterResume)
      await page.getByTestId("sep-cancel-close-button").click()
      await dialog.waitFor({ state: "hidden", timeout: 10_000 })

      // Review-required -> explains state, no Resume settlement, submission disabled
      const revEligPromise = page.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${reviewOrder.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page.goto(`${app.baseUrl}/app/orders/${reviewOrder.orderId}`, { waitUntil: "domcontentloaded" })
      await revEligPromise
      const revMenu = await openOrderHeaderMenu(page, reviewOrder.displayId)
      await revMenu.click()
      await dialog.waitFor({ state: "visible", timeout: 10_000 })
      expect(await page.getByTestId("sep-cancel-state").innerText()).toContain("Requires review")
      expect(await page.getByTestId("sep-cancel-resume-button").count()).toBe(0)
      expect(await page.getByTestId("sep-cancel-disabled-submit").isDisabled()).toBe(true)
      await page.getByTestId("sep-cancel-close-button").click()
      await dialog.waitFor({ state: "hidden", timeout: 10_000 })

      // Fulfilled / unavailable -> explains state, no Resume settlement, submission disabled
      const fulEligPromise = page.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${fulfilledOrder.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page.goto(`${app.baseUrl}/app/orders/${fulfilledOrder.orderId}`, { waitUntil: "domcontentloaded" })
      await fulEligPromise
      const fulMenu = await openOrderHeaderMenu(page, fulfilledOrder.displayId)
      await fulMenu.click()
      await dialog.waitFor({ state: "visible", timeout: 10_000 })
      expect(await page.getByTestId("sep-cancel-state").innerText()).toContain("Unavailable")
      expect(await page.getByTestId("sep-cancel-resume-button").count()).toBe(0)
      expect(await page.getByTestId("sep-cancel-disabled-submit").isDisabled()).toBe(true)
      await page.getByTestId("sep-cancel-close-button").click()
      await dialog.waitFor({ state: "hidden", timeout: 10_000 })
    } finally {
      providerRefundSpy.mockRestore()
      await context.close()
    }
  })
})
