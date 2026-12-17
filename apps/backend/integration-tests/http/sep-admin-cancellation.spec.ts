import { randomUUID } from "node:crypto"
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

import { ORDER_CANCELLATION_MODULE } from "../../src/modules/order-cancellation"
import type OrderCancellationService from "../../src/modules/order-cancellation/service"
import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import SepPaymentProvider from "../../src/modules/payment-sep/provider"
import { ORDER_CANCELLATION_SEP_POLICY_KEY } from "../../src/policies/order-cancellation-sep"
import { WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY } from "../../src/policies/wallet-top-up-adjustment"
import { WALLET_TOP_UP_RESOLUTION_POLICY_KEY } from "../../src/policies/wallet-top-up-resolution"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(180_000)

const AMOUNT = 50_000

describe("Admin SEP cancellation to wallet (ORDER-15 & ORDER-16)", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let publishableKey: string
  let regionId: string
  let salesChannelId: string
  let freeShippingOptionId: string
  let bootstrapSuperAdminId: string

  function token(id: string, type: "customer" | "user", roles?: string[]) {
    return generateJwtToken(
      {
        actor_id: id,
        actor_type: type,
        auth_identity_id: randomUUID(),
        ...(roles ? { app_metadata: { roles } } : {}),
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
            description: `Test role ${name}`,
            policy_ids: policyKeys.map((key) => ids.get(key)!),
          },
        ],
      },
    })
    return result[0]
  }

  async function createEmailPassAdminSession(roleIds: string[], label: string) {
    const suffix = randomUUID()
    const email = `sep-admin-cancel-${label}-${suffix}@example.test`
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
    return { id: user.id, email, token: jwt, cookie: rawCookie.split(";")[0] }
  }

  function sessionFetch(path: string, cookie: string, init: RequestInit = {}) {
    return fetch(`${app.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        ...(init.headers ?? {}),
      },
    })
  }

  function storeFetch(path: string, auth: string, body?: Record<string, unknown>) {
    return fetch(`${app.baseUrl}${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": publishableKey,
        Authorization: `Bearer ${auth}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  }

  beforeAll(async () => {
    app = await startSepTestApp()
    const { container } = app
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: {
        regions: [{
          name: `SEP Admin Cancel ${randomUUID()}`,
          currency_code: "irr",
          payment_providers: [SEP_PROVIDER_ID, "pp_system_default"],
        }],
      },
    })
    regionId = region.id
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({
      name: `SEP Admin Cancel ${randomUUID()}`,
    })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: "SEP Admin Cancel key", type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token
    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `SEP Admin Cancel Loc ${randomUUID()}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: location.id, add: [salesChannelId] },
    })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `SEP Admin Cancel Profile ${randomUUID()}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `SEP Admin Cancel Set ${randomUUID()}`, type: "shipping",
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
          name: `SEP Admin Cancel Zone ${randomUUID()}`,
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [{ type: "country", country_code: "ir" }],
        }],
      },
    })
    const { result: [shippingOption] } = await createShippingOptionsWorkflow(container).run({
      input: [{
        name: "Manual admin test shipping",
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
      email: `sep-admin-bootstrap-${randomUUID()}@example.test`,
    })
    await link.create({
      [Modules.USER]: { user_id: bootstrapUser.id },
      [Modules.RBAC]: { rbac_role_id: "role_super_admin" },
    })
    bootstrapSuperAdminId = bootstrapUser.id
  })

  afterAll(async () => {
    await app?.shutdown()
  })

  async function paidSep(options: { pastFollowUp?: boolean; withWalletAccount?: boolean } = {}) {
    const { container } = app
    const email = `sep-admin-cust-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email,
      first_name: "Test",
      last_name: "Customer",
      has_account: true,
    })
    const customerAuth = token(customer.id, "customer")
    const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
    const wallet = options.withWalletAccount === false
      ? null
      : await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })

    const cartService = container.resolve(Modules.CART)
    const cart = await cartService.createCarts({
      customer_id: customer.id,
      email,
      region_id: regionId,
      sales_channel_id: salesChannelId,
      currency_code: "irr",
      shipping_address: { address_1: "Test address", country_code: "ir" },
      items: [{ title: "SEP admin cancel item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
    })
    await cartService.addShippingMethods(cart.id, [{
      name: "Manual admin test shipping",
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

    const admissions = checkoutAdmissions(container)
    const [fixture] = await admissions.listSepGatewayFixtures({ attempt_id: id })
    const paidAt = options.pastFollowUp ? new Date(Date.now() - 25 * 60 * 60_000) : fixture.paid_at!
    const verifyAt = new Date(paidAt.getTime() + 60_000)
    if (options.pastFollowUp) {
      await admissions.updateSepGatewayFixtures({ id: fixture.id, paid_at: paidAt })
      await admissions.updateCheckoutAdmissions({ id, callback_received_at: paidAt, next_check_at: verifyAt })
      await reconcileFixtureSep(container, id, verifyAt)
      const callback = await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })
      expect(callback.status).toBe(302)
    } else {
      const callback = await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })
      expect(callback.status).toBe(302)
      await reconcileFixtureSep(container, id, verifyAt)
    }
    let attempt = await admissions.retrieveCheckoutAdmission(id)
    expect(attempt.status).toBe("applied")
    if (options.pastFollowUp) {
      await reconcileFixtureSep(container, id, attempt.follow_up_due_at!)
      attempt = await admissions.retrieveCheckoutAdmission(id)
      await reconcileFixtureSep(container, id, attempt.next_check_at!)
      attempt = await admissions.retrieveCheckoutAdmission(id)
    }
    const orderId = attempt.order_id!
    const paymentId = attempt.payment_id!
    const cancellations = container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
    const orders = container.resolve(Modules.ORDER)
    const payments = container.resolve(Modules.PAYMENT)

    return {
      orderId,
      paymentId,
      customer,
      customerAuth,
      attempt,
      admissions,
      cancellations,
      orders,
      payments,
      storeCredit,
      adminPath: `/admin/orders/${orderId}/cancel-to-wallet`,
      storePath: `/store/orders/${orderId}/cancel-to-wallet`,
      audit: () => cancellations.listOrderCancellations({ order_id: orderId }),
      accounts: () => storeCredit.listStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" }),
      ledger: async () => {
        const accs = await storeCredit.listStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
        if (!accs.length) return []
        return storeCredit.listAccountTransactions({ account_id: accs[0].id })
      },
      balance: async () => {
        const accs = await storeCredit.listStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
        if (!accs.length) return 0
        return Number((await storeCredit.retrieveAccountStats({ account_id: accs[0].id })).balance)
      },
      wallet,
    }
  }

  async function nonSepManualOrder(currencyCode = "irr") {
    const { container } = app
    const email = `nonsep-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
    const order = await container.resolve(Modules.ORDER).createOrders({
      customer_id: customer.id,
      email,
      currency_code: currencyCode,
      region_id: regionId,
      sales_channel_id: salesChannelId,
      items: [{ title: "Non-SEP item", quantity: 1, unit_price: AMOUNT }],
    })
    return { order, customer }
  }

  async function fulfillmentFixture(orderId: string, adminCookie: string) {
    const { container } = app
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const order = await container.resolve(Modules.ORDER).retrieveOrder(orderId, { relations: ["items"] })
    const profile = await fulfillment.createShippingProfiles({ name: `AdminSEP ${randomUUID()}`, type: "default" })
    const set = await fulfillment.createFulfillmentSets({ name: `AdminSEP ${randomUUID()}`, type: "shipping" })
    const zone = await fulfillment.createServiceZones({
      name: `AdminSEP zone ${randomUUID()}`, fulfillment_set_id: set.id, geo_zones: [{ type: "country", country_code: "ir" }],
    })
    const location = await container.resolve(Modules.STOCK_LOCATION).createStockLocations({ name: `AdminSEP wh ${randomUUID()}` })
    const option = await fulfillment.createShippingOptions({
      name: "AdminSEP fulfillment", price_type: "flat", service_zone_id: zone.id, shipping_profile_id: profile.id,
      provider_id: "manual_manual", type: { label: "Fixture", description: "Fixture", code: "fixture" },
    })
    const item = { id: order.items![0].id, quantity: 1 }
    const path = `/admin/orders/${orderId}/fulfillments`
    return {
      fulfillment,
      item,
      create: () => sessionFetch(path, adminCookie, {
        method: "POST",
        body: JSON.stringify({ items: [item], location_id: location.id, shipping_option_id: option.id }),
      }),
      links: async () => (await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "order_fulfillment", filters: { order_id: orderId }, fields: ["fulfillment_id"],
      })).data,
    }
  }

  it("enforces Super Admin default access, dual RBAC permissions, same-session grant/revoke, and policy isolation (ORDER-15)", async () => {
    const policyMap = await policyIdsForKeys([ORDER_CANCELLATION_SEP_POLICY_KEY])
    const sepCancelPolicyId = policyMap.get(ORDER_CANCELLATION_SEP_POLICY_KEY)
    expect(sepCancelPolicyId).toBeTruthy()

    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa")
    const ordinaryRole = await createRoleWithPolicies(`OrdOrderRead-${randomUUID()}`, ["order:read"])
    const noOrderReadRole = await createRoleWithPolicies(`SepNoOrderRead-${randomUUID()}`, [ORDER_CANCELLATION_SEP_POLICY_KEY])
    const unrelatedWalletRole = await createRoleWithPolicies(`UnrelatedWallet-${randomUUID()}`, [
      "order:read",
      WALLET_TOP_UP_RESOLUTION_POLICY_KEY,
      WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY,
    ])
    const toggleRole = await createRoleWithPolicies(`ToggleSepCancel-${randomUUID()}`, ["order:read"])

    const ordinaryAdmin = await createEmailPassAdminSession([ordinaryRole.id], "ordinary")
    const noOrderReadAdmin = await createEmailPassAdminSession([noOrderReadRole.id], "noread")
    const unrelatedAdmin = await createEmailPassAdminSession([unrelatedWalletRole.id], "unrelated")
    const toggleAdmin = await createEmailPassAdminSession([toggleRole.id], "toggle")

    // Policy appears in assignable policies list (filtered and unpaginated)
    const filtered = await sessionFetch(
      `/admin/rbac/policies/assignable?q=${encodeURIComponent(ORDER_CANCELLATION_SEP_POLICY_KEY)}`,
      superAdmin.cookie,
    )
    expect(filtered.status).toBe(200)
    const filteredBody = (await filtered.json()) as { policies: Array<{ id: string; key: string }> }
    expect(filteredBody.policies.some((p) => p.id === sepCancelPolicyId && p.key === ORDER_CANCELLATION_SEP_POLICY_KEY)).toBe(true)

    const allAssignable = await sessionFetch("/admin/rbac/policies/assignable", superAdmin.cookie)
    expect(allAssignable.status).toBe(200)
    const allAssignableBody = (await allAssignable.json()) as { policies: Array<{ id: string; key: string }> }
    expect(allAssignableBody.policies.some((p) => p.id === sepCancelPolicyId && p.key === ORDER_CANCELLATION_SEP_POLICY_KEY)).toBe(true)

    const fixture = await paidSep()

    // Unauthenticated & customer denied (401)
    expect((await fetch(`${app.baseUrl}${fixture.adminPath}`)).status).toBe(401)
    expect((await storeFetch(fixture.adminPath, fixture.customerAuth)).status).toBe(401)
    expect((await storeFetch(fixture.adminPath, fixture.customerAuth, { reason: "nope" })).status).toBe(401)

    // Ordinary admin, no-order-read admin, unrelated wallet admin, and ungranted toggleAdmin all denied (403)
    for (const denied of [ordinaryAdmin, noOrderReadAdmin, unrelatedAdmin, toggleAdmin]) {
      expect((await sessionFetch(fixture.adminPath, denied.cookie)).status).toBe(403)
      expect((await sessionFetch(fixture.adminPath, denied.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Should be denied" }),
      })).status).toBe(403)
    }

    // Grant SEP cancel policy to toggleRole in-session
    const grantRes = await sessionFetch(`/admin/rbac/roles/${toggleRole.id}/policies`, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ policies: [sepCancelPolicyId] }),
    })
    expect(grantRes.status).toBe(200)

    const grantedGet = await sessionFetch(fixture.adminPath, toggleAdmin.cookie)
    expect(grantedGet.status).toBe(200)
    expect(await grantedGet.json()).toMatchObject({ state: "eligible", can_cancel: true })

    // Revoke SEP cancel policy in-session -> immediate 403 on NEXT request
    const revokeRes = await sessionFetch(
      `/admin/rbac/roles/${toggleRole.id}/policies/${sepCancelPolicyId}`,
      superAdmin.cookie,
      { method: "DELETE" },
    )
    expect(revokeRes.status).toBe(200)

    expect((await sessionFetch(fixture.adminPath, toggleAdmin.cookie)).status).toBe(403)
    expect((await sessionFetch(fixture.adminPath, toggleAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "After revoke" }),
    })).status).toBe(403)

    // Grant again and execute cancellation via selected admin
    expect((await sessionFetch(`/admin/rbac/roles/${toggleRole.id}/policies`, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ policies: [sepCancelPolicyId] }),
    })).status).toBe(200)

    const selectedCancel = await sessionFetch(fixture.adminPath, toggleAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Selected operator cancellation" }),
    })
    expect(selectedCancel.status).toBe(200)
    expect(await selectedCancel.json()).toMatchObject({
      success: true,
      order_id: fixture.orderId,
      status: "completed",
      audit: {
        initiated_by_actor_type: "admin",
        initiated_by_actor_id: toggleAdmin.id,
        reason: "Selected operator cancellation",
      },
    })

    // Super Admin can read completed state without explicit policy assignment
    const saRead = await sessionFetch(fixture.adminPath, superAdmin.cookie)
    expect(saRead.status).toBe(200)
    expect(await saRead.json()).toMatchObject({
      state: "completed",
      read_only: true,
      can_cancel: false,
      can_resume: false,
      audit: {
        initiated_by_actor_type: "admin",
        initiated_by_actor_id: toggleAdmin.id,
        reason: "Selected operator cancellation",
      },
    })
  })

  it("handles Admin eligibility, new cancellation, completed replay, reason validation, no stock reservation, and no gateway refund (ORDER-16)", async () => {
    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa-16")
    const fixture = await paidSep({ pastFollowUp: false, withWalletAccount: false })

    // Verify no inventory reservation exists on order items (only shipping/line items created directly on cart)
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: reservations } = await query.graph({
      entity: "reservation_item",
      fields: ["id"],
      filters: { line_item_id: (await fixture.orders.retrieveOrder(fixture.orderId, { relations: ["items"] })).items!.map((i) => i.id) },
    })
    expect(reservations).toHaveLength(0)

    // Pre-24h inquiry order with no stock reservation is eligible
    const eligRes = await sessionFetch(fixture.adminPath, superAdmin.cookie)
    expect(eligRes.status).toBe(200)
    const eligBody = await eligRes.json()
    expect(eligBody).toMatchObject({
      order_id: fixture.orderId,
      sep: true,
      state: "eligible",
      can_cancel: true,
      can_resume: false,
      read_only: false,
      refund: { settlement_type: "store_credit", amount: AMOUNT, currency_code: "irr" },
      destination: {
        settlement_type: "store_credit",
        customer_id: fixture.customer.id,
        customer_email: fixture.customer.email,
        currency_code: "irr",
        store_credit_account_id: null,
      },
    })

    // Missing or whitespace reason is rejected with 400 and leaves no side effects
    for (const invalidBody of [{}, { reason: "   " }]) {
      const badRes = await sessionFetch(fixture.adminPath, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify(invalidBody),
      })
      expect(badRes.status).toBe(400)
    }
    expect(await fixture.audit()).toHaveLength(0)
    expect(await fixture.ledger()).toHaveLength(0)

    // Native /admin/orders/:id/cancel still rejects SEP orders
    const nativeCancel = await sessionFetch(`/admin/orders/${fixture.orderId}/cancel`, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({}),
    })
    expect(nativeCancel.status).toBe(400)

    // Spy on gateway refund and payment refund APIs to guarantee zero gateway refund calls
    const providerRefundSpy = jest.spyOn(SepPaymentProvider.prototype, "refundPayment")
    const paymentRefundSpy = jest.spyOn(fixture.payments, "refundPayment")
    try {
      const cancelRes = await sessionFetch(fixture.adminPath, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Customer requested cancellation via support" }),
      })
      expect(cancelRes.status).toBe(200)
      const cancelBody = await cancelRes.json()
      expect(cancelBody).toMatchObject({
        success: true,
        order_id: fixture.orderId,
        status: "completed",
        already_processed: false,
        payment_source: "sep",
        refund: { settlement_type: "store_credit", amount: AMOUNT, currency_code: "irr" },
        audit: {
          status: "completed",
          initiated_by_actor_type: "admin",
          initiated_by_actor_id: superAdmin.id,
          reason: "Customer requested cancellation via support",
          ledger_reference_id: `order_cancellation_refund:${fixture.orderId}`,
        },
      })
      expect(providerRefundSpy).not.toHaveBeenCalled()
      expect(paymentRefundSpy).not.toHaveBeenCalled()

      // Completed replay returns recorded outcome without creating duplicate credit or overwriting reason
      const replayRes = await sessionFetch(fixture.adminPath, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Different replay reason" }),
      })
      expect(replayRes.status).toBe(200)
      expect(await replayRes.json()).toMatchObject({
        success: true,
        order_id: fixture.orderId,
        status: "completed",
        already_processed: true,
        audit: {
          initiated_by_actor_type: "admin",
          initiated_by_actor_id: superAdmin.id,
          reason: "Customer requested cancellation via support",
        },
      })
      expect(providerRefundSpy).not.toHaveBeenCalled()
      expect(paymentRefundSpy).not.toHaveBeenCalled()
    } finally {
      providerRefundSpy.mockRestore()
      paymentRefundSpy.mockRestore()
    }

    const ledgerEntries = await fixture.ledger()
    expect(ledgerEntries).toHaveLength(1)
    expect(ledgerEntries[0]).toMatchObject({
      type: "credit",
      reference: "order_cancellation",
      reference_id: `order_cancellation_refund:${fixture.orderId}`,
    })
    expect(Number(ledgerEntries[0].amount)).toBe(AMOUNT)
    expect(await fixture.balance()).toBe(AMOUNT)
    expect((await fixture.orders.retrieveOrder(fixture.orderId)).status).toBe("canceled")
  })

  it("reports unavailable with reason for ineligible orders and preserves native non-SEP cancellation (ORDER-16)", async () => {
    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa-inelig")

    // 1. Non-SEP order returns unavailable + non_sep_order, rejected on Admin SEP cancel, and succeeds via native cancel
    const { order: nonSep } = await nonSepManualOrder("irr")
    const nonSepElig = await sessionFetch(`/admin/orders/${nonSep.id}/cancel-to-wallet`, superAdmin.cookie)
    expect(nonSepElig.status).toBe(200)
    expect(await nonSepElig.json()).toMatchObject({
      sep: false,
      state: "unavailable",
      can_cancel: false,
      can_resume: false,
      read_only: false,
      reason_code: "non_sep_order",
    })
    expect((await sessionFetch(`/admin/orders/${nonSep.id}/cancel-to-wallet`, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Non-SEP test" }),
    })).status).toBe(400)
    expect((await sessionFetch(`/admin/orders/${nonSep.id}/cancel`, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({}),
    })).status).toBe(200)
    expect((await app.container.resolve(Modules.ORDER).retrieveOrder(nonSep.id)).status).toBe("canceled")

    // 2. Mixed, disputed, refunded, fulfilled SEP orders
    for (const kind of ["mixed", "disputed", "refunded", "fulfilled"] as const) {
      const f = await paidSep()
      if (kind === "mixed") {
        await f.orders.createOrderCreditLines([{
          order_id: f.orderId, reference: "store-credit", reference_id: randomUUID(), amount: 1,
        }])
      } else if (kind === "disputed") {
        await f.admissions.updateCheckoutAdmissions({ id: f.attempt.id, gateway_disputed_at: new Date() })
      } else if (kind === "refunded") {
        const spy = jest.spyOn(SepPaymentProvider.prototype, "refundPayment").mockImplementationOnce(async () => ({ data: {} }) as never)
        try {
          await f.payments.refundPayment({ payment_id: f.paymentId, amount: AMOUNT })
        } finally {
          spy.mockRestore()
        }
      } else {
        const order = await f.orders.retrieveOrder(f.orderId, { relations: ["items"] })
        await f.orders.registerFulfillment({ order_id: order.id, items: [{ id: order.items![0].id, quantity: 1 }] })
      }

      const res = await sessionFetch(f.adminPath, superAdmin.cookie)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toMatchObject({
        sep: true,
        state: "unavailable",
        can_cancel: false,
        can_resume: false,
        read_only: false,
      })
      expect(typeof body.reason).toBe("string")
      expect(body.reason.length).toBeGreaterThan(0)
      expect((await sessionFetch(f.adminPath, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Blocked state" }),
      })).status).toBe(400)
      expect(await f.audit()).toHaveLength(0)
      expect(await f.ledger()).toHaveLength(0)
    }
  })

  it("recovers unfinished settlement after credit committed while preserving original actor and reason across Admin, Customer, and legacy audits (ORDER-15 & ORDER-16)", async () => {
    const adminRole = await createRoleWithPolicies(`RecoveryAdmin-${randomUUID()}`, [
      "order:read",
      ORDER_CANCELLATION_SEP_POLICY_KEY,
    ])
    const adminA = await createEmailPassAdminSession([adminRole.id], "rec-a")
    const adminB = await createEmailPassAdminSession([adminRole.id], "rec-b")

    // Case 1: Admin A initiates, credit commits, then order cancellation fails -> Admin B resumes
    const f1 = await paidSep()
    const cancelSpy1 = jest.spyOn(f1.orders, "cancel").mockRejectedValueOnce(new Error("Simulated cancel failure after credit"))
    try {
      const failRes = await sessionFetch(f1.adminPath, adminA.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Admin A initial reason" }),
      })
      expect(failRes.status).toBeGreaterThanOrEqual(400)
    } finally {
      cancelSpy1.mockRestore()
    }

    expect(await f1.ledger()).toHaveLength(1)
    expect(await f1.balance()).toBe(AMOUNT)
    expect((await f1.orders.retrieveOrder(f1.orderId)).status).not.toBe("canceled")

    const elig1 = await sessionFetch(f1.adminPath, adminB.cookie)
    expect(elig1.status).toBe(200)
    expect(await elig1.json()).toMatchObject({
      state: "recoverable",
      can_cancel: false,
      can_resume: true,
      read_only: false,
      refund: { amount: AMOUNT, currency_code: "irr" },
      audit: {
        status: "failed",
        initiated_by_actor_type: "admin",
        initiated_by_actor_id: adminA.id,
        reason: "Admin A initial reason",
      },
    })

    const providerRefundSpy = jest.spyOn(SepPaymentProvider.prototype, "refundPayment")
    const creditSpy = jest.spyOn(f1.storeCredit, "creditAccounts")
    try {
      const resumeRes = await sessionFetch(f1.adminPath, adminB.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Admin B attempt to overwrite reason" }),
      })
      expect(resumeRes.status).toBe(200)
      expect(await resumeRes.json()).toMatchObject({
        success: true,
        status: "completed",
        recovered: true,
        audit: {
          initiated_by_actor_type: "admin",
          initiated_by_actor_id: adminA.id,
          reason: "Admin A initial reason",
        },
      })
      expect(creditSpy).not.toHaveBeenCalled()
      expect(providerRefundSpy).not.toHaveBeenCalled()
    } finally {
      creditSpy.mockRestore()
      providerRefundSpy.mockRestore()
    }
    expect(await f1.ledger()).toHaveLength(1)
    expect(await f1.balance()).toBe(AMOUNT)
    expect((await f1.orders.retrieveOrder(f1.orderId)).status).toBe("canceled")

    // Case 2: Admin A initiates, credit commits, order cancel fails -> Customer resumes via Store endpoint
    const f2 = await paidSep()
    const cancelSpy2 = jest.spyOn(f2.orders, "cancel").mockRejectedValueOnce(new Error("Simulated cancel failure before customer resume"))
    try {
      await sessionFetch(f2.adminPath, adminA.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Admin A before customer resume" }),
      })
    } finally {
      cancelSpy2.mockRestore()
    }
    const custResume = await storeFetch(f2.storePath, f2.customerAuth, { reason: "Customer resume overwrite attempt" })
    expect(custResume.status).toBe(200)
    expect(await f2.ledger()).toHaveLength(1)
    expect((await f2.orders.retrieveOrder(f2.orderId)).status).toBe("canceled")
    expect((await f2.audit())[0]).toMatchObject({
      status: "completed",
      initiated_by_actor_type: "admin",
      initiated_by_actor_id: adminA.id,
      reason: "Admin A before customer resume",
    })

    // Case 3: Customer initiates, credit commits, order cancel fails -> Admin B resumes
    const f3 = await paidSep()
    const cancelSpy3 = jest.spyOn(f3.orders, "cancel").mockRejectedValueOnce(new Error("Simulated cancel failure before admin resume"))
    try {
      await storeFetch(f3.storePath, f3.customerAuth, { reason: "Customer original reason" })
    } finally {
      cancelSpy3.mockRestore()
    }
    const adminResume = await sessionFetch(f3.adminPath, adminB.cookie, {
      method: "POST",
      body: JSON.stringify({}),
    })
    expect(adminResume.status).toBe(200)
    expect(await adminResume.json()).toMatchObject({
      audit: {
        initiated_by_actor_type: "customer",
        initiated_by_actor_id: f3.customer.id,
        reason: "Customer original reason",
      },
    })
    expect(await f3.ledger()).toHaveLength(1)

    // Case 4: Legacy audit (null actor_type/actor_id) is preserved without overwriting
    const f4 = await paidSep()
    const cancelSpy4 = jest.spyOn(f4.orders, "cancel").mockRejectedValueOnce(new Error("Legacy failure"))
    try {
      await storeFetch(f4.storePath, f4.customerAuth, { reason: "Legacy reason" })
    } finally {
      cancelSpy4.mockRestore()
    }
    const [legacyAudit] = await f4.audit()
    await f4.cancellations.updateOrderCancellations({
      id: legacyAudit.id,
      initiated_by_actor_type: null,
      initiated_by_actor_id: null,
    })
    const legacyElig = await sessionFetch(f4.adminPath, adminB.cookie)
    expect(legacyElig.status).toBe(200)
    expect(await legacyElig.json()).toMatchObject({
      state: "recoverable",
      can_resume: true,
      audit: {
        initiated_by_actor_type: null,
        initiated_by_actor_id: null,
        reason: "Legacy reason",
      },
    })
    const legacyResume = await sessionFetch(f4.adminPath, adminB.cookie, {
      method: "POST",
      body: JSON.stringify({}),
    })
    expect(legacyResume.status).toBe(200)
    expect((await f4.audit())[0]).toMatchObject({
      status: "completed",
      initiated_by_actor_type: null,
      initiated_by_actor_id: null,
      reason: "Legacy reason",
    })
  })

  it("blocks settlement when audit/ledger evidence requires review (ORDER-16)", async () => {
    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa-review")
    const f = await paidSep()

    const creditSpy = jest.spyOn(f.storeCredit, "creditAccounts").mockRejectedValueOnce(new Error("Lost before ledger write"))
    try {
      const res = await sessionFetch(f.adminPath, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Failed before credit" }),
      })
      expect(res.status).toBe(409)
    } finally {
      creditSpy.mockRestore()
    }

    const reviewElig = await sessionFetch(f.adminPath, superAdmin.cookie)
    expect(reviewElig.status).toBe(200)
    expect(await reviewElig.json()).toMatchObject({
      state: "requires_review",
      can_cancel: false,
      can_resume: false,
      read_only: false,
      reason_code: "credit_verification_failed",
    })
    expect((await sessionFetch(f.adminPath, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Retry blocked" }),
    })).status).toBe(409)
    expect(await f.ledger()).toHaveLength(0)
    expect((await f.orders.retrieveOrder(f.orderId)).status).not.toBe("canceled")
  })

  it("handles concurrent Admin and customer cancellations and both race outcomes with fulfillment (ORDER-16)", async () => {
    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa-race")

    // 1. Concurrent Admin + customer cancellation
    const fConcurrent = await paidSep()
    const [adminRes, customerRes] = await Promise.all([
      sessionFetch(fConcurrent.adminPath, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Admin concurrent reason" }),
      }),
      storeFetch(fConcurrent.storePath, fConcurrent.customerAuth, { reason: "Customer concurrent reason" }),
    ])
    expect([adminRes.status, customerRes.status]).toEqual([200, 200])
    expect(await fConcurrent.ledger()).toHaveLength(1)
    expect(await fConcurrent.balance()).toBe(AMOUNT)
    const [concAudit, dupAudit] = await fConcurrent.audit()
    expect(dupAudit).toBeUndefined()
    expect(concAudit.status).toBe("completed")
    expect(["admin", "customer"]).toContain(concAudit.initiated_by_actor_type)
    expect((await fConcurrent.orders.retrieveOrder(fConcurrent.orderId)).status).toBe("canceled")

    // 2. Fulfillment wins race against Admin cancellation
    const fFulfillWins = await paidSep({ pastFollowUp: true })
    const dispatch1 = await fulfillmentFixture(fFulfillWins.orderId, superAdmin.cookie)
    let entered1!: () => void
    let release1!: () => void
    const reached1 = new Promise<void>((resolve) => { entered1 = resolve })
    const gate1 = new Promise<void>((resolve) => { release1 = resolve })
    const origCreate = dispatch1.fulfillment.createFulfillment.bind(dispatch1.fulfillment)
    const createSpy1 = jest.spyOn(dispatch1.fulfillment, "createFulfillment").mockImplementationOnce(async (...args) => {
      entered1()
      await gate1
      return origCreate(...args)
    })
    const fulfReq1 = dispatch1.create()
    let adminCancelReq1: Promise<Response> | undefined
    try {
      await Promise.race([reached1, fulfReq1.then(() => { throw new Error("Fulfillment returned early") })])
      adminCancelReq1 = sessionFetch(fFulfillWins.adminPath, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Admin late race" }),
      })
    } finally {
      release1()
      await fulfReq1
      createSpy1.mockRestore()
    }
    expect((await fulfReq1).status).toBe(200)
    expect((await adminCancelReq1)?.status).toBe(400)
    expect(await fFulfillWins.audit()).toHaveLength(0)
    expect(await fFulfillWins.ledger()).toHaveLength(0)

    // 3. Admin cancellation wins race against fulfillment
    const fCancelWins = await paidSep({ pastFollowUp: true })
    const dispatch2 = await fulfillmentFixture(fCancelWins.orderId, superAdmin.cookie)
    let entered2!: () => void
    let release2!: () => void
    const reached2 = new Promise<void>((resolve) => { entered2 = resolve })
    const gate2 = new Promise<void>((resolve) => { release2 = resolve })
    const origCredit = fCancelWins.storeCredit.creditAccounts.bind(fCancelWins.storeCredit)
    const creditSpy2 = jest.spyOn(fCancelWins.storeCredit, "creditAccounts").mockImplementationOnce(async (...args) => {
      entered2()
      await gate2
      return origCredit(...args)
    })
    const createSpy2 = jest.spyOn(dispatch2.fulfillment, "createFulfillment")
    const adminCancelReq2 = sessionFetch(fCancelWins.adminPath, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Admin won race" }),
    })
    let fulfReq2: Promise<Response> | undefined
    try {
      await Promise.race([reached2, adminCancelReq2.then(() => { throw new Error("Cancel returned early") })])
      fulfReq2 = dispatch2.create()
    } finally {
      release2()
      await adminCancelReq2
      creditSpy2.mockRestore()
    }
    try {
      expect((await adminCancelReq2).status).toBe(200)
      expect((await fulfReq2)?.status).toBe(409)
      expect(createSpy2).not.toHaveBeenCalled()
      expect(await dispatch2.links()).toHaveLength(0)
      expect(await fCancelWins.ledger()).toHaveLength(1)
      expect(await fCancelWins.balance()).toBe(AMOUNT)
      expect((await fCancelWins.orders.retrieveOrder(fCancelWins.orderId)).status).toBe("canceled")
    } finally {
      createSpy2.mockRestore()
    }
  })
})
