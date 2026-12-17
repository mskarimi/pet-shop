import { randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import path from "node:path"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import {
  assignUserRolesWorkflow,
  createApiKeysWorkflow,
  createOrderPaymentCollectionWorkflow,
  createRbacRolesWorkflow,
  createRegionsWorkflow,
  createServiceZonesWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  markPaymentCollectionAsPaid,
} from "@medusajs/medusa/core-flows"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"

import { ORDER_CANCELLATION_MODULE } from "../../src/modules/order-cancellation"
import type OrderCancellationService from "../../src/modules/order-cancellation/service"
import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import SepPaymentProvider from "../../src/modules/payment-sep/provider"
import { ORDER_CANCELLATION_WALLET_POLICY_KEY } from "../../src/policies/order-cancellation-wallet"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(240_000)

const AMOUNT = 50_000
const playwrightModule = process.env.SEP_STOREFRONT_PLAYWRIGHT_MODULE
const describeBrowser = playwrightModule ? describe : describe.skip

describeBrowser("Built production-mode Medusa Admin Chrome verification (ORDER-19 & ORDER-20)", () => {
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
    const email = `payments-wallet-ui-${label}-${suffix}@example.test`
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

  function paymentsCard(page: any) {
    return page
      .locator("div.shadow-elevation-card-rest")
      .filter({ has: page.getByRole("heading", { name: /^Payments$/i }) })
      .first()
  }

  function trackMutations(page: any) {
    const mutations: string[] = []
    const listener = (req: any) => {
      if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method())) {
        mutations.push(`${req.method()} ${req.url()}`)
      }
    }
    page.on("request", listener)
    return {
      mutations,
      clear: () => { mutations.length = 0 },
      stop: () => page.off("request", listener),
    }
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
          name: `Payments & Wallet Browser ${randomUUID()}`,
          currency_code: "irr",
          payment_providers: [SEP_PROVIDER_ID, "pp_system_default"],
        }],
      },
    })
    regionId = region.id
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({
      name: `Payments & Wallet Browser ${randomUUID()}`,
    })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: "Payments & Wallet Browser key", type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token
    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `Payments & Wallet Loc ${randomUUID()}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: location.id, add: [salesChannelId] },
    })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `Payments & Wallet Profile ${randomUUID()}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `Payments & Wallet Set ${randomUUID()}`, type: "shipping",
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
          name: `Payments & Wallet Zone ${randomUUID()}`,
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
      email: `payments-wallet-bootstrap-${randomUUID()}@example.test`,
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
    const email = `sep-pay-ui-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email,
      first_name: "SEP",
      last_name: "Viewer",
      has_account: true,
    })
    const customerAuth = customerToken(customer.id)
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
      items: [{ title: "SEP payments UI item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
    })
    await cartService.addShippingMethods(cart.id, [{
      name: "Manual browser test shipping",
      shipping_option_id: freeShippingOptionId,
      amount: 0,
    }])

    const refresh = await storeFetch(`/store/carts/${cart.id}/refresh-pricing`, customerAuth, {})
    expect(refresh.status).toBe(200)
    const { quote_revision } = await refresh.json()
    const initiation = await storeFetch(`/store/carts/${cart.id}/sep-payment`, customerAuth, { quote_revision })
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
      customerAuth,
      wallet,
      orders,
      storeCredit,
      cancellations: container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE),
    }
  }

  async function paidWalletOrder(options: { stripPaymentCollections?: boolean } = {}) {
    const { container } = app
    const email = `wallet-pay-ui-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email,
      first_name: "Wallet",
      last_name: "Viewer",
      has_account: true,
    })
    const customerAuth = customerToken(customer.id)
    const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
    const wallet = await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
    await storeCredit.creditAccounts([{
      account_id: wallet.id,
      amount: AMOUNT,
      reference: "wallet_top_up",
      reference_id: `ui-topup-${randomUUID()}`,
    }])

    const cartService = container.resolve(Modules.CART)
    const cart = await cartService.createCarts({
      customer_id: customer.id,
      email,
      region_id: regionId,
      sales_channel_id: salesChannelId,
      currency_code: "irr",
      shipping_address: { address_1: "Test address", country_code: "ir" },
      items: [{ title: "Wallet UI item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
    })
    await cartService.addShippingMethods(cart.id, [{
      name: "Manual browser test shipping",
      shipping_option_id: freeShippingOptionId,
      amount: 0,
    }])

    const refresh = await storeFetch(`/store/carts/${cart.id}/refresh-pricing`, customerAuth, {})
    expect(refresh.status).toBe(200)
    const { quote_revision } = await refresh.json()
    const complete = await storeFetch(`/store/carts/${cart.id}/complete-with-store-credit`, customerAuth, {
      quote_revision,
    })
    expect(complete.status).toBe(201)
    const completeBody = await complete.json()
    const orderId = completeBody.order_id as string

    if (options.stripPaymentCollections) {
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: orderRows } = await query.graph({
        entity: "order",
        fields: ["id", "payment_collections.id"],
        filters: { id: orderId },
      })
      const link = container.resolve(ContainerRegistrationKeys.LINK)
      for (const pc of orderRows?.[0]?.payment_collections ?? []) {
        if (pc?.id) {
          await link.dismiss({
            [Modules.ORDER]: { order_id: orderId },
            [Modules.PAYMENT]: { payment_collection_id: pc.id },
          })
        }
      }
    }

    const orders = container.resolve(Modules.ORDER)
    const order = await orders.retrieveOrder(orderId)
    return {
      orderId,
      displayId: order.display_id!,
      customer,
      customerAuth,
      wallet,
      orders,
      storeCredit,
      ledger: () => storeCredit.listAccountTransactions({ account_id: wallet.id }),
      balance: async () => Number((await storeCredit.retrieveAccountStats({ account_id: wallet.id })).balance),
    }
  }

  async function nonSepCapturedSystemOrder() {
    const { container } = app
    const email = `sys-captured-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
    const order = await container.resolve(Modules.ORDER).createOrders({
      customer_id: customer.id,
      email,
      currency_code: "irr",
      region_id: regionId,
      sales_channel_id: salesChannelId,
      items: [{ title: "System captured item", quantity: 1, unit_price: AMOUNT }],
    })
    const { result: collections } = await createOrderPaymentCollectionWorkflow(container).run({
      input: { order_id: order.id, amount: AMOUNT },
    })
    await markPaymentCollectionAsPaid(container).run({
      input: {
        order_id: order.id,
        payment_collection_id: collections[0].id,
        captured_by: bootstrapSuperAdminId,
      },
    })
    return { orderId: order.id, displayId: order.display_id! }
  }

  it("hides native Refund on SEP payments before and after wallet settlement, renders verified wallet refund after reload without mutations, omits unverified settlements, and preserves Refund for non-SEP payments (ORDER-19)", async () => {
    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa-19")
    const sepOrder = await paidSep()
    const sepCustomerCanceled = await paidSep()
    const unverifiedSep = await paidSep()
    await unverifiedSep.cancellations.createOrderCancellations({
      order_id: unverifiedSep.orderId,
      customer_id: unverifiedSep.customer.id,
      amount: AMOUNT,
      currency_code: "irr",
      status: "failed",
      reason: "Unverified settlement",
    })
    const systemOrder = await nonSepCapturedSystemOrder()

    const { context, page } = await openAdminContext(superAdmin)
    const tracker = trackMutations(page)
    try {
      // 1. Before cancellation on SEP order -> Captured visible, no Refund action, no completed wallet refund, zero mutations
      const beforeWalletRefund = page.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${sepOrder.orderId}/wallet-refund`) && res.request().method() === "GET",
      )
      await page.goto(`${app.baseUrl}/app/orders/${sepOrder.orderId}`, { waitUntil: "domcontentloaded" })
      await beforeWalletRefund

      const card = paymentsCard(page)
      await card.waitFor({ state: "visible", timeout: 15_000 })
      const beforeCardText = await card.innerText()
      expect(beforeCardText).toContain("Captured")
      expect(beforeCardText).toContain("50,000")
      expect(beforeCardText.toLowerCase()).toContain("pp_sep_sep")
      expect(await card.locator('button[aria-haspopup="menu"]').count()).toBe(0)
      expect(await page.getByTestId("payments-wallet-refund-entry").count()).toBe(0)
      expect(tracker.mutations).toHaveLength(0)

      // 2. Cancel via existing Cancel order action -> Payments updates with verified wallet refund & survives reload with zero mutations
      const cancelItem = await openOrderHeaderMenu(page, sepOrder.displayId)
      await cancelItem.click()
      await page.getByTestId("sep-cancel-dialog").waitFor({ state: "visible", timeout: 10_000 })
      await page.getByTestId("sep-cancel-reason-input").fill("ORDER-19 SEP cancel")
      await page.getByTestId("sep-cancel-confirm-button").click()
      await page.getByTestId("sep-cancel-dialog").waitFor({ state: "hidden", timeout: 15_000 })

      await page.getByTestId("payments-wallet-refund-entry").waitFor({ state: "visible", timeout: 10_000 })
      tracker.clear()

      const reloadWalletRefund = page.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${sepOrder.orderId}/wallet-refund`) && res.request().method() === "GET",
      )
      await page.reload({ waitUntil: "domcontentloaded" })
      await reloadWalletRefund
      await page.getByTestId("payments-wallet-refund-entry").waitFor({ state: "visible", timeout: 10_000 })

      const afterCardText = await card.innerText()
      expect(afterCardText).toContain("Captured")
      expect(afterCardText).toContain("50,000")
      expect(await card.locator('button[aria-haspopup="menu"]').count()).toBe(0)
      const entryText = await page.getByTestId("payments-wallet-refund-entry").innerText()
      expect(entryText).toContain("Refunded to customer wallet")
      expect(await page.getByTestId("payments-wallet-refund-amount").innerText()).toContain("50,000 IRR")
      expect(tracker.mutations).toHaveLength(0)

      // 3. Customer-initiated SEP cancellation also displays verified wallet refund in Payments without mutations
      expect((await storeFetch(`/store/orders/${sepCustomerCanceled.orderId}/cancel-to-wallet`, sepCustomerCanceled.customerAuth, {
        reason: "Customer SEP cancel",
      })).status).toBe(200)
      tracker.clear()
      const custWalletRefund = page.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${sepCustomerCanceled.orderId}/wallet-refund`) && res.request().method() === "GET",
      )
      await page.goto(`${app.baseUrl}/app/orders/${sepCustomerCanceled.orderId}`, { waitUntil: "domcontentloaded" })
      await custWalletRefund
      await page.getByTestId("payments-wallet-refund-entry").waitFor({ state: "visible", timeout: 10_000 })
      expect(await paymentsCard(page).innerText()).toContain("Captured")
      expect(await paymentsCard(page).locator('button[aria-haspopup="menu"]').count()).toBe(0)
      expect(await page.getByTestId("payments-wallet-refund-amount").innerText()).toContain("50,000 IRR")
      expect(tracker.mutations).toHaveLength(0)

      // 4. Incomplete / unverified SEP settlement shows NO completed wallet refund & sends zero mutations
      tracker.clear()
      const unverifiedRes = page.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${unverifiedSep.orderId}/wallet-refund`) && res.request().method() === "GET",
      )
      await page.goto(`${app.baseUrl}/app/orders/${unverifiedSep.orderId}`, { waitUntil: "domcontentloaded" })
      await unverifiedRes
      await paymentsCard(page).waitFor({ state: "visible", timeout: 10_000 })
      expect(await paymentsCard(page).innerText()).toContain("Captured")
      expect(await page.getByTestId("payments-wallet-refund-entry").count()).toBe(0)
      expect(tracker.mutations).toHaveLength(0)

      // 5. Non-SEP captured payment preserves native Refund action
      await page.goto(`${app.baseUrl}/app/orders/${systemOrder.orderId}`, { waitUntil: "domcontentloaded" })
      const sysCard = paymentsCard(page)
      await sysCard.waitFor({ state: "visible", timeout: 15_000 })
      const payMenuTrigger = sysCard.locator('button[aria-haspopup="menu"]').first()
      await payMenuTrigger.waitFor({ state: "visible", timeout: 10_000 })
      await payMenuTrigger.click()
      const refundItem = page.getByRole("menuitem", { name: /^Refund$/i })
      await refundItem.waitFor({ state: "visible", timeout: 10_000 })
      expect(await refundItem.getAttribute("aria-disabled")).not.toBe("true")
    } finally {
      tracker.stop()
      await context.close()
    }
  })

  it("supports Admin wallet-paid cancellation with grant/revoke RBAC, zero native payment row display after reload, customer cancellation display, and preserved SEP/native flows (ORDER-20)", async () => {
    const policyMap = await policyIdsForKeys([ORDER_CANCELLATION_WALLET_POLICY_KEY])
    const walletPolicyId = policyMap.get(ORDER_CANCELLATION_WALLET_POLICY_KEY)!
    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa-20-ui")
    const toggleRole = await createRoleWithPolicies(`BrowserWalletToggle-${randomUUID()}`, ["order:read"])
    const noReadRole = await createRoleWithPolicies(`BrowserWalletNoRead-${randomUUID()}`, [ORDER_CANCELLATION_WALLET_POLICY_KEY])
    const toggleAdmin = await createEmailPassAdminSession([toggleRole.id], "toggle-20-ui")
    const noReadAdmin = await createEmailPassAdminSession([noReadRole.id], "noread-20-ui")

    // Wallet-paid order with NO native payment rows
    const adminWalletOrder = await paidWalletOrder({ stripPaymentCollections: true })
    const customerWalletOrder = await paidWalletOrder({ stripPaymentCollections: true })
    const unverifiedWalletOrder = await paidWalletOrder({ stripPaymentCollections: true })
    await app.container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE).createOrderCancellations({
      order_id: unverifiedWalletOrder.orderId,
      customer_id: unverifiedWalletOrder.customer.id,
      amount: AMOUNT,
      currency_code: "irr",
      status: "failed",
      reason: "Failed pre-credit",
    })

    // 1. Grant/revoke RBAC in Chrome UI + cancel wallet-paid order + verify Payments after reload
    const { context: ctx1, page: page1 } = await openAdminContext(toggleAdmin)
    const providerRefundSpy = jest.spyOn(SepPaymentProvider.prototype, "refundPayment")
    try {
      const deniedEligPromise = page1.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${adminWalletOrder.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page1.goto(`${app.baseUrl}/app/orders/${adminWalletOrder.orderId}`, { waitUntil: "domcontentloaded" })
      await deniedEligPromise
      const disabledCancel = await openOrderHeaderMenu(page1, adminWalletOrder.displayId)
      expect(await disabledCancel.getAttribute("aria-disabled")).toBe("true")

      // Grant policy -> reload -> enabled
      expect((await sessionFetch(`/admin/rbac/roles/${toggleRole.id}/policies`, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ policies: [walletPolicyId] }),
      })).status).toBe(200)

      const grantedEligPromise = page1.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${adminWalletOrder.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page1.reload({ waitUntil: "domcontentloaded" })
      await grantedEligPromise
      const enabledCancel = await openOrderHeaderMenu(page1, adminWalletOrder.displayId)
      expect(await enabledCancel.getAttribute("aria-disabled")).not.toBe("true")

      // Revoke policy -> reload -> disabled again
      expect((await sessionFetch(
        `/admin/rbac/roles/${toggleRole.id}/policies/${walletPolicyId}`,
        superAdmin.cookie,
        { method: "DELETE" },
      )).status).toBe(200)

      const revokedEligPromise = page1.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${adminWalletOrder.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page1.reload({ waitUntil: "domcontentloaded" })
      await revokedEligPromise
      const revokedCancel = await openOrderHeaderMenu(page1, adminWalletOrder.displayId)
      expect(await revokedCancel.getAttribute("aria-disabled")).toBe("true")

      // Grant again -> open wallet cancellation dialog -> confirm with reason
      expect((await sessionFetch(`/admin/rbac/roles/${toggleRole.id}/policies`, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ policies: [walletPolicyId] }),
      })).status).toBe(200)

      const readyEligPromise = page1.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${adminWalletOrder.orderId}/cancel-to-wallet`) && res.request().method() === "GET",
      )
      await page1.reload({ waitUntil: "domcontentloaded" })
      await readyEligPromise
      const readyCancel = await openOrderHeaderMenu(page1, adminWalletOrder.displayId)
      await readyCancel.click()

      const dialog = page1.getByTestId("sep-cancel-dialog")
      await dialog.waitFor({ state: "visible", timeout: 10_000 })
      expect(await dialog.innerText()).toContain("Wallet-paid order cancellation")
      expect(await page1.getByTestId("sep-cancel-state").innerText()).toContain("Eligible for wallet cancellation")
      expect(await page1.getByTestId("sep-cancel-refund-amount").innerText()).toContain("50,000 IRR")
      expect(await page1.getByTestId("sep-cancel-destination").innerText()).toContain(adminWalletOrder.wallet.id)

      await page1.getByTestId("sep-cancel-reason-input").fill("Browser wallet cancellation reason")
      await page1.getByTestId("sep-cancel-confirm-button").click()
      await dialog.waitFor({ state: "hidden", timeout: 15_000 })

      expect(providerRefundSpy).not.toHaveBeenCalled()
      expect((await adminWalletOrder.orders.retrieveOrder(adminWalletOrder.orderId)).status).toBe("canceled")
      expect(await adminWalletOrder.balance()).toBe(AMOUNT)
      const credits = (await adminWalletOrder.ledger()).filter((tx) => tx.reference === "order_cancellation")
      expect(credits).toHaveLength(1)
      expect(credits[0].reference_id).toBe(`order_cancellation_refund:${adminWalletOrder.orderId}`)

      // Payments shows verified wallet refund even with ZERO native payment rows, and survives reload with zero mutations
      const tracker = trackMutations(page1)
      const reloadRefund = page1.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${adminWalletOrder.orderId}/wallet-refund`) && res.request().method() === "GET",
      )
      await page1.reload({ waitUntil: "domcontentloaded" })
      await reloadRefund
      await page1.getByTestId("payments-wallet-refund-entry").waitFor({ state: "visible", timeout: 10_000 })
      expect(await page1.getByTestId("payments-wallet-refund-entry").innerText()).toContain("Refunded to customer wallet")
      expect(await page1.getByTestId("payments-wallet-refund-amount").innerText()).toContain("50,000 IRR")
      expect(tracker.mutations).toHaveLength(0)

      // Reopen Cancel action -> read-only completed result with zero submission controls & zero mutations
      const reopenMenu = await openOrderHeaderMenu(page1, adminWalletOrder.displayId)
      await reopenMenu.click()
      await dialog.waitFor({ state: "visible", timeout: 10_000 })
      await page1.getByTestId("sep-cancel-readonly-result").waitFor({ state: "visible", timeout: 10_000 })
      expect(await page1.getByTestId("sep-cancel-audit").innerText()).toContain(`admin:${toggleAdmin.id}`)
      expect(await page1.getByTestId("sep-cancel-audit").innerText()).toContain("Browser wallet cancellation reason")
      expect(await page1.getByTestId("sep-cancel-confirm-button").count()).toBe(0)
      await page1.getByTestId("sep-cancel-close-button").click()
      await dialog.waitFor({ state: "hidden", timeout: 10_000 })
      expect(tracker.mutations).toHaveLength(0)

      // 2. Customer-initiated wallet-paid cancellation (zero native payment rows) displays in Payments after reload
      expect((await storeFetch(`/store/orders/${customerWalletOrder.orderId}/cancel-to-wallet`, customerWalletOrder.customerAuth, {
        reason: "Customer wallet cancel UI",
      })).status).toBe(200)
      tracker.clear()
      const custRefundRes = page1.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${customerWalletOrder.orderId}/wallet-refund`) && res.request().method() === "GET",
      )
      await page1.goto(`${app.baseUrl}/app/orders/${customerWalletOrder.orderId}`, { waitUntil: "domcontentloaded" })
      await custRefundRes
      await page1.getByTestId("payments-wallet-refund-entry").waitFor({ state: "visible", timeout: 10_000 })
      expect(await page1.getByTestId("payments-wallet-refund-amount").innerText()).toContain("50,000 IRR")
      expect(tracker.mutations).toHaveLength(0)

      // 3. Unverified wallet-paid settlement shows NO completed wallet refund entry
      tracker.clear()
      const unverifiedRes = page1.waitForResponse((res: any) =>
        res.url().includes(`/admin/orders/${unverifiedWalletOrder.orderId}/wallet-refund`) && res.request().method() === "GET",
      )
      await page1.goto(`${app.baseUrl}/app/orders/${unverifiedWalletOrder.orderId}`, { waitUntil: "domcontentloaded" })
      await unverifiedRes
      await paymentsCard(page1).waitFor({ state: "visible", timeout: 10_000 })
      expect(await page1.getByTestId("payments-wallet-refund-entry").count()).toBe(0)
      expect(tracker.mutations).toHaveLength(0)
      tracker.stop()
    } finally {
      providerRefundSpy.mockRestore()
      await ctx1.close()
    }

    // 4. Admin missing order:read gets 403 on both order read and wallet-refund/cancel-to-wallet endpoints
    const { context: ctx2, page: page2 } = await openAdminContext(noReadAdmin)
    try {
      const deniedStatuses: number[] = []
      page2.on("response", (res: any) => {
        if (res.url().includes(`/admin/orders/${adminWalletOrder.orderId}`)) {
          deniedStatuses.push(res.status())
        }
      })
      await page2.goto(`${app.baseUrl}/app/orders/${adminWalletOrder.orderId}`, { waitUntil: "networkidle" })
      expect(deniedStatuses.some((s) => s === 403)).toBe(true)
      expect(await page2.getByTestId("payments-wallet-refund-entry").count()).toBe(0)
      expect(await page2.getByTestId("sep-cancel-dialog").count()).toBe(0)
    } finally {
      await ctx2.close()
    }
  })
})
