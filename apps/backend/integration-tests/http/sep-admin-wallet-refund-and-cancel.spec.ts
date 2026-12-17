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
import { ORDER_CANCELLATION_SEP_POLICY_KEY } from "../../src/policies/order-cancellation-sep"
import { ORDER_CANCELLATION_WALLET_POLICY_KEY } from "../../src/policies/order-cancellation-wallet"
import { WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY } from "../../src/policies/wallet-top-up-adjustment"
import { WALLET_TOP_UP_RESOLUTION_POLICY_KEY } from "../../src/policies/wallet-top-up-resolution"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(180_000)

const AMOUNT = 50_000

describe("Admin verified wallet refund & wallet-paid cancellation (ORDER-18 & ORDER-20)", () => {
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
    const email = `wallet-cancel-${label}-${suffix}@example.test`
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
          name: `Wallet Refund & Cancel ${randomUUID()}`,
          currency_code: "irr",
          payment_providers: [SEP_PROVIDER_ID, "pp_system_default"],
        }],
      },
    })
    regionId = region.id
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({
      name: `Wallet Refund & Cancel ${randomUUID()}`,
    })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: "Wallet Refund & Cancel key", type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token
    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `Wallet Refund Loc ${randomUUID()}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: location.id, add: [salesChannelId] },
    })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `Wallet Refund Profile ${randomUUID()}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `Wallet Refund Set ${randomUUID()}`, type: "shipping",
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
          name: `Wallet Refund Zone ${randomUUID()}`,
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [{ type: "country", country_code: "ir" }],
        }],
      },
    })
    const { result: [shippingOption] } = await createShippingOptionsWorkflow(container).run({
      input: [{
        name: "Manual wallet test shipping",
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
      email: `wallet-cancel-bootstrap-${randomUUID()}@example.test`,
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

  async function paidSep() {
    const { container } = app
    const email = `sep-refund-cust-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email,
      first_name: "SEP",
      last_name: "Customer",
      has_account: true,
    })
    const customerAuth = token(customer.id, "customer")
    const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
    await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })

    const cartService = container.resolve(Modules.CART)
    const cart = await cartService.createCarts({
      customer_id: customer.id,
      email,
      region_id: regionId,
      sales_channel_id: salesChannelId,
      currency_code: "irr",
      shipping_address: { address_1: "Test address", country_code: "ir" },
      items: [{ title: "SEP item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
    })
    await cartService.addShippingMethods(cart.id, [{
      name: "Manual wallet test shipping",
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
    const verifyAt = new Date(fixture.paid_at!.getTime() + 60_000)
    const callback = await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })
    expect(callback.status).toBe(302)
    await reconcileFixtureSep(container, id, verifyAt)

    const attempt = await admissions.retrieveCheckoutAdmission(id)
    expect(attempt.status).toBe("applied")
    const orderId = attempt.order_id!
    const paymentId = attempt.payment_id!

    return {
      orderId,
      paymentId,
      attempt,
      customer,
      customerAuth,
      admissions,
      cancellations: container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE),
      orders: container.resolve(Modules.ORDER),
      payments: container.resolve(Modules.PAYMENT),
      storeCredit,
      walletRefundPath: `/admin/orders/${orderId}/wallet-refund`,
      adminCancelPath: `/admin/orders/${orderId}/cancel-to-wallet`,
      storeCancelPath: `/store/orders/${orderId}/cancel-to-wallet`,
      audit: () => container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE).listOrderCancellations({ order_id: orderId }),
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
    }
  }

  async function paidWalletOrder(options: { stripPaymentCollections?: boolean } = {}) {
    const { container } = app
    const email = `wallet-cust-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email,
      first_name: "Wallet",
      last_name: "Customer",
      has_account: true,
    })
    const customerAuth = token(customer.id, "customer")
    const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
    const wallet = await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
    await storeCredit.creditAccounts([{
      account_id: wallet.id,
      amount: AMOUNT,
      reference: "wallet_top_up",
      reference_id: `seed-topup-${randomUUID()}`,
    }])

    const cartService = container.resolve(Modules.CART)
    const cart = await cartService.createCarts({
      customer_id: customer.id,
      email,
      region_id: regionId,
      sales_channel_id: salesChannelId,
      currency_code: "irr",
      shipping_address: { address_1: "Test address", country_code: "ir" },
      items: [{ title: "Wallet item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
    })
    await cartService.addShippingMethods(cart.id, [{
      name: "Manual wallet test shipping",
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
    expect(completeBody.success).toBe(true)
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
    const cancellations = container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
    return {
      orderId,
      cartId: cart.id,
      customer,
      customerAuth,
      wallet,
      orders,
      payments: container.resolve(Modules.PAYMENT),
      cancellations,
      storeCredit,
      walletRefundPath: `/admin/orders/${orderId}/wallet-refund`,
      adminCancelPath: `/admin/orders/${orderId}/cancel-to-wallet`,
      storeCancelPath: `/store/orders/${orderId}/cancel-to-wallet`,
      audit: () => cancellations.listOrderCancellations({ order_id: orderId }),
      ledger: () => storeCredit.listAccountTransactions({ account_id: wallet.id }),
      balance: async () => Number((await storeCredit.retrieveAccountStats({ account_id: wallet.id })).balance),
    }
  }

  async function nonSepNonWalletOrder() {
    const { container } = app
    const email = `nonsep-nonwallet-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
    const order = await container.resolve(Modules.ORDER).createOrders({
      customer_id: customer.id,
      email,
      currency_code: "irr",
      region_id: regionId,
      sales_channel_id: salesChannelId,
      items: [{ title: "Manual item", quantity: 1, unit_price: AMOUNT }],
    })
    return { order, customer }
  }

  it("exposes verified SEP wallet refund with order:read and omits pending, failed, or mismatched evidence (ORDER-18)", async () => {
    const orderReadRole = await createRoleWithPolicies(`OrderReadOnly-${randomUUID()}`, ["order:read"])
    const noReadRole = await createRoleWithPolicies(`NoOrderRead-${randomUUID()}`, [ORDER_CANCELLATION_SEP_POLICY_KEY])
    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa-18")
    const orderReadAdmin = await createEmailPassAdminSession([orderReadRole.id], "read-18")
    const noReadAdmin = await createEmailPassAdminSession([noReadRole.id], "noread-18")

    // 1. Admin-initiated SEP cancellation
    const adminCanceled = await paidSep()
    expect((await sessionFetch(adminCanceled.walletRefundPath, noReadAdmin.cookie)).status).toBe(403)
    const beforeRes = await sessionFetch(adminCanceled.walletRefundPath, orderReadAdmin.cookie)
    expect(beforeRes.status).toBe(200)
    expect(await beforeRes.json()).toEqual({
      order_id: adminCanceled.orderId,
      payment_source: "sep",
      wallet_refund: null,
    })

    // Native SEP refund remains blocked before cancellation
    const directRefundBefore = await sessionFetch(`/admin/payments/${adminCanceled.paymentId}/refund`, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT }),
    })
    expect(directRefundBefore.status).toBe(400)

    expect((await sessionFetch(adminCanceled.adminCancelPath, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "ORDER-18 admin cancel" }),
    })).status).toBe(200)

    const afterAdminRes = await sessionFetch(adminCanceled.walletRefundPath, orderReadAdmin.cookie)
    expect(afterAdminRes.status).toBe(200)
    const afterAdminBody = await afterAdminRes.json()
    expect(afterAdminBody).toMatchObject({
      order_id: adminCanceled.orderId,
      payment_source: "sep",
      wallet_refund: {
        status: "completed",
        settlement_type: "store_credit",
        payment_source: "sep",
        amount: AMOUNT,
        currency_code: "irr",
        ledger_reference_id: `order_cancellation_refund:${adminCanceled.orderId}`,
        initiated_by_actor_type: "admin",
        initiated_by_actor_id: superAdmin.id,
        reason: "ORDER-18 admin cancel",
      },
    })
    expect(Number.isInteger(afterAdminBody.wallet_refund.amount)).toBe(true)

    // Native SEP refund remains blocked after wallet settlement
    const directRefundAfter = await sessionFetch(`/admin/payments/${adminCanceled.paymentId}/refund`, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT }),
    })
    expect(directRefundAfter.status).toBe(400)

    // 2. Customer-initiated SEP cancellation
    const customerCanceled = await paidSep()
    expect((await storeFetch(customerCanceled.storeCancelPath, customerCanceled.customerAuth, {
      reason: "Customer cancel",
    })).status).toBe(200)
    const afterCustomerRes = await sessionFetch(customerCanceled.walletRefundPath, superAdmin.cookie)
    expect(afterCustomerRes.status).toBe(200)
    expect(await afterCustomerRes.json()).toMatchObject({
      order_id: customerCanceled.orderId,
      payment_source: "sep",
      wallet_refund: {
        status: "completed",
        payment_source: "sep",
        amount: AMOUNT,
        currency_code: "irr",
        initiated_by_actor_type: "customer",
        initiated_by_actor_id: customerCanceled.customer.id,
      },
    })

    // 3. Historical completed SEP audit (null actor fields & null ledger_reference_id)
    const historical = await paidSep()
    const [histWallet] = await historical.storeCredit.listStoreCreditAccounts({
      customer_id: historical.customer.id,
      currency_code: "irr",
    })
    const [histCredit] = await historical.storeCredit.creditAccounts([{
      account_id: histWallet.id,
      amount: AMOUNT,
      reference: "order_cancellation",
      reference_id: `order_cancellation_refund:${historical.orderId}`,
    }])
    await historical.orders.cancel(historical.orderId)
    await historical.cancellations.createOrderCancellations({
      order_id: historical.orderId,
      customer_id: historical.customer.id,
      amount: AMOUNT,
      currency_code: "irr",
      status: "completed",
      reason: null,
      initiated_by_actor_type: null,
      initiated_by_actor_id: null,
      ledger_reference_id: null,
      store_credit_account_id: histWallet.id,
      store_credit_transaction_id: histCredit.id,
    })
    const histRes = await sessionFetch(historical.walletRefundPath, orderReadAdmin.cookie)
    expect(histRes.status).toBe(200)
    expect(await histRes.json()).toMatchObject({
      order_id: historical.orderId,
      payment_source: "sep",
      wallet_refund: {
        status: "completed",
        amount: AMOUNT,
        currency_code: "irr",
        account_id: histWallet.id,
        transaction_id: histCredit.id,
        ledger_reference_id: `order_cancellation_refund:${historical.orderId}`,
      },
    })

    // 4. Pending audit, failed audit, and mismatched evidence return wallet_refund: null
    const pendingSep = await paidSep()
    await pendingSep.cancellations.createOrderCancellations({
      order_id: pendingSep.orderId,
      customer_id: pendingSep.customer.id,
      amount: AMOUNT,
      currency_code: "irr",
      status: "pending",
      reason: "Still pending",
    })
    expect((await (await sessionFetch(pendingSep.walletRefundPath, orderReadAdmin.cookie)).json()).wallet_refund).toBeNull()

    const failedSep = await paidSep()
    await failedSep.cancellations.createOrderCancellations({
      order_id: failedSep.orderId,
      customer_id: failedSep.customer.id,
      amount: AMOUNT,
      currency_code: "irr",
      status: "failed",
      reason: "Failed settlement",
    })
    expect((await (await sessionFetch(failedSep.walletRefundPath, orderReadAdmin.cookie)).json()).wallet_refund).toBeNull()

    const mismatchedSep = await paidSep()
    const [mismatchedWallet] = await mismatchedSep.storeCredit.listStoreCreditAccounts({
      customer_id: mismatchedSep.customer.id,
      currency_code: "irr",
    })
    const [mismatchedCredit] = await mismatchedSep.storeCredit.creditAccounts([{
      account_id: mismatchedWallet.id,
      amount: AMOUNT,
      reference: "order_cancellation",
      reference_id: `order_cancellation_refund:${mismatchedSep.orderId}`,
    }])
    await mismatchedSep.orders.cancel(mismatchedSep.orderId)
    await mismatchedSep.cancellations.createOrderCancellations({
      order_id: mismatchedSep.orderId,
      customer_id: mismatchedSep.customer.id,
      amount: AMOUNT - 1000, // mismatched amount
      currency_code: "irr",
      status: "completed",
      store_credit_account_id: mismatchedWallet.id,
      store_credit_transaction_id: mismatchedCredit.id,
    })
    expect((await (await sessionFetch(mismatchedSep.walletRefundPath, orderReadAdmin.cookie)).json()).wallet_refund).toBeNull()

    const wrongAdmissionSep = await paidSep()
    const [waWallet] = await wrongAdmissionSep.storeCredit.listStoreCreditAccounts({
      customer_id: wrongAdmissionSep.customer.id,
      currency_code: "irr",
    })
    const [waCredit] = await wrongAdmissionSep.storeCredit.creditAccounts([{
      account_id: waWallet.id,
      amount: AMOUNT,
      reference: "order_cancellation",
      reference_id: `order_cancellation_refund:${wrongAdmissionSep.orderId}`,
    }])
    await wrongAdmissionSep.orders.cancel(wrongAdmissionSep.orderId)
    await wrongAdmissionSep.cancellations.createOrderCancellations({
      order_id: wrongAdmissionSep.orderId,
      customer_id: wrongAdmissionSep.customer.id,
      amount: AMOUNT,
      currency_code: "irr",
      status: "completed",
      store_credit_account_id: waWallet.id,
      store_credit_transaction_id: waCredit.id,
    })
    await wrongAdmissionSep.admissions.updateCheckoutAdmissions({
      id: wrongAdmissionSep.attempt.id,
      payment_id: "pay_mismatched",
    })
    expect((await (await sessionFetch(wrongAdmissionSep.walletRefundPath, orderReadAdmin.cookie)).json()).wallet_refund).toBeNull()
  })

  it("enforces ORDER-20 RBAC (Super Admin, dual permissions, grant/revoke, and SEP vs wallet-paid isolation)", async () => {
    const policyMap = await policyIdsForKeys([
      ORDER_CANCELLATION_WALLET_POLICY_KEY,
      ORDER_CANCELLATION_SEP_POLICY_KEY,
    ])
    const walletPolicyId = policyMap.get(ORDER_CANCELLATION_WALLET_POLICY_KEY)!
    expect(walletPolicyId).toBeTruthy()

    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa-20")
    const orderReadOnlyRole = await createRoleWithPolicies(`WalletReadOnly-${randomUUID()}`, ["order:read"])
    const missingOrderReadRole = await createRoleWithPolicies(`WalletNoOrderRead-${randomUUID()}`, [
      ORDER_CANCELLATION_WALLET_POLICY_KEY,
    ])
    const sepOnlyRole = await createRoleWithPolicies(`SepOnly-${randomUUID()}`, [
      "order:read",
      ORDER_CANCELLATION_SEP_POLICY_KEY,
    ])
    const unrelatedRole = await createRoleWithPolicies(`UnrelatedWallet-${randomUUID()}`, [
      "order:read",
      WALLET_TOP_UP_RESOLUTION_POLICY_KEY,
      WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY,
    ])
    const toggleRole = await createRoleWithPolicies(`WalletToggle-${randomUUID()}`, ["order:read"])

    const orderReadAdmin = await createEmailPassAdminSession([orderReadOnlyRole.id], "read-only")
    const noReadAdmin = await createEmailPassAdminSession([missingOrderReadRole.id], "no-read")
    const sepOnlyAdmin = await createEmailPassAdminSession([sepOnlyRole.id], "sep-only")
    const unrelatedAdmin = await createEmailPassAdminSession([unrelatedRole.id], "unrelated")
    const toggleAdmin = await createEmailPassAdminSession([toggleRole.id], "toggle")

    const walletOrder = await paidWalletOrder({ stripPaymentCollections: true })
    const sepOrder = await paidSep()

    for (const denied of [orderReadAdmin, noReadAdmin, sepOnlyAdmin, unrelatedAdmin]) {
      expect((await sessionFetch(walletOrder.adminCancelPath, denied.cookie)).status).toBe(403)
      expect((await sessionFetch(walletOrder.adminCancelPath, denied.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Denied attempt" }),
      })).status).toBe(403)
    }

    // Grant wallet-paid policy to toggleAdmin -> works on walletOrder, denied on sepOrder
    expect((await sessionFetch(`/admin/rbac/roles/${toggleRole.id}/policies`, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ policies: [walletPolicyId] }),
    })).status).toBe(200)

    expect((await sessionFetch(sepOrder.adminCancelPath, toggleAdmin.cookie)).status).toBe(403)
    expect((await sessionFetch(sepOrder.adminCancelPath, toggleAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Wrong policy for SEP" }),
    })).status).toBe(403)

    const grantedElig = await sessionFetch(walletOrder.adminCancelPath, toggleAdmin.cookie)
    expect(grantedElig.status).toBe(200)
    expect(await grantedElig.json()).toMatchObject({
      order_id: walletOrder.orderId,
      sep: false,
      payment_source: "store_credit",
      state: "eligible",
      can_cancel: true,
      refund: { settlement_type: "store_credit", amount: AMOUNT, currency_code: "irr" },
      destination: { store_credit_account_id: walletOrder.wallet.id, currency_code: "irr" },
    })

    // Revoke wallet-paid policy -> denied again
    expect((await sessionFetch(
      `/admin/rbac/roles/${toggleRole.id}/policies/${walletPolicyId}`,
      superAdmin.cookie,
      { method: "DELETE" },
    )).status).toBe(200)
    expect((await sessionFetch(walletOrder.adminCancelPath, toggleAdmin.cookie)).status).toBe(403)
    expect((await sessionFetch(walletOrder.adminCancelPath, toggleAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Revoked" }),
    })).status).toBe(403)
    expect(await walletOrder.audit()).toHaveLength(0)

    // Super Admin succeeds by default
    expect((await sessionFetch(walletOrder.adminCancelPath, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Super Admin wallet cancel" }),
    })).status).toBe(200)
    expect(await walletOrder.balance()).toBe(AMOUNT)
  })

  it("rejects direct native cancellation for wallet-paid orders, handles reason/replay/ineligible orders, and exposes verified refund (ORDER-20)", async () => {
    const walletRole = await createRoleWithPolicies(`WalletOps-${randomUUID()}`, [
      "order:read",
      ORDER_CANCELLATION_WALLET_POLICY_KEY,
    ])
    const walletAdmin = await createEmailPassAdminSession([walletRole.id], "ops-20")
    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa-ops-20")

    // 1. Wallet-paid order with NO native payment rows
    const noPayRow = await paidWalletOrder({ stripPaymentCollections: true })
    expect(await noPayRow.balance()).toBe(0)

    // Direct native Admin cancel is rejected and leaves order & ledger intact
    const directNative = await sessionFetch(`/admin/orders/${noPayRow.orderId}/cancel`, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({}),
    })
    expect(directNative.status).toBe(400)
    expect((await noPayRow.orders.retrieveOrder(noPayRow.orderId)).status).not.toBe("canceled")
    expect(await noPayRow.balance()).toBe(0)
    expect(await noPayRow.audit()).toHaveLength(0)
    expect((await noPayRow.ledger()).filter((tx) => tx.reference === "order_cancellation")).toHaveLength(0)

    // Missing/blank reason rejected with 400 and zero side effects
    for (const invalid of [{}, { reason: "   " }]) {
      const bad = await sessionFetch(noPayRow.adminCancelPath, walletAdmin.cookie, {
        method: "POST",
        body: JSON.stringify(invalid),
      })
      expect(bad.status).toBe(400)
    }
    expect(await noPayRow.audit()).toHaveLength(0)

    // Admin cancel succeeds -> credits wallet once, cancels order, records actor & reason
    const okRes = await sessionFetch(noPayRow.adminCancelPath, walletAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Customer requested wallet refund" }),
    })
    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toMatchObject({
      success: true,
      order_id: noPayRow.orderId,
      status: "completed",
      already_processed: false,
      payment_source: "store_credit",
      refund: { settlement_type: "store_credit", amount: AMOUNT, currency_code: "irr" },
      audit: {
        status: "completed",
        initiated_by_actor_type: "admin",
        initiated_by_actor_id: walletAdmin.id,
        reason: "Customer requested wallet refund",
        ledger_reference_id: `order_cancellation_refund:${noPayRow.orderId}`,
      },
    })
    expect((await noPayRow.orders.retrieveOrder(noPayRow.orderId)).status).toBe("canceled")
    expect(await noPayRow.balance()).toBe(AMOUNT)

    // Replay returns completed outcome with stable balance and preserved actor/reason
    const replay = await sessionFetch(noPayRow.adminCancelPath, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Different reason on replay" }),
    })
    expect(replay.status).toBe(200)
    expect(await replay.json()).toMatchObject({
      already_processed: true,
      payment_source: "store_credit",
      audit: {
        initiated_by_actor_type: "admin",
        initiated_by_actor_id: walletAdmin.id,
        reason: "Customer requested wallet refund",
      },
    })
    expect(await noPayRow.balance()).toBe(AMOUNT)

    // Verified wallet-refund endpoint works with zero native payment rows
    const refundInfo = await sessionFetch(noPayRow.walletRefundPath, walletAdmin.cookie)
    expect(refundInfo.status).toBe(200)
    expect(await refundInfo.json()).toMatchObject({
      order_id: noPayRow.orderId,
      payment_source: "store_credit",
      wallet_refund: {
        status: "completed",
        payment_source: "store_credit",
        amount: AMOUNT,
        currency_code: "irr",
        account_id: noPayRow.wallet.id,
        initiated_by_actor_type: "admin",
        initiated_by_actor_id: walletAdmin.id,
        reason: "Customer requested wallet refund",
      },
    })

    // 2. Native non-SEP non-wallet order still cancels via native endpoint
    const { order: manualOrder } = await nonSepNonWalletOrder()
    const nativeManualCancel = await sessionFetch(`/admin/orders/${manualOrder.id}/cancel`, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({}),
    })
    expect(nativeManualCancel.status).toBe(200)
    expect((await app.container.resolve(Modules.ORDER).retrieveOrder(manualOrder.id)).status).toBe("canceled")

    // 3. Ineligible wallet-paid orders: fulfilled, mixed-source, missing debit
    const fulfilledWallet = await paidWalletOrder()
    const loadedFulfilled = await fulfilledWallet.orders.retrieveOrder(fulfilledWallet.orderId, { relations: ["items"] })
    await fulfilledWallet.orders.registerFulfillment({
      order_id: fulfilledWallet.orderId,
      items: [{ id: loadedFulfilled.items![0].id, quantity: 1 }],
    })
    expect((await (await sessionFetch(fulfilledWallet.adminCancelPath, walletAdmin.cookie)).json())).toMatchObject({
      state: "unavailable",
      reason_code: "order_fulfilled",
    })
    expect((await sessionFetch(fulfilledWallet.adminCancelPath, walletAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Fulfilled" }),
    })).status).toBe(400)

    const mixedWallet = await paidWalletOrder()
    await mixedWallet.orders.createOrderCreditLines([{
      order_id: mixedWallet.orderId,
      reference: "gift-card",
      reference_id: randomUUID(),
      amount: 1000,
    }])
    expect((await (await sessionFetch(mixedWallet.adminCancelPath, walletAdmin.cookie)).json())).toMatchObject({
      state: "unavailable",
      reason_code: "mixed_payment_source",
    })
    expect((await sessionFetch(mixedWallet.adminCancelPath, walletAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Mixed" }),
    })).status).toBe(400)

    const missingDebit = await paidWalletOrder()
    await missingDebit.orders.updateOrders(missingDebit.orderId, {
      metadata: {
        payment_source: "store_credit",
        store_credit_account_id: missingDebit.wallet.id,
        store_credit_debit_transaction_id: "sc_trx_missing",
      },
    })
    expect((await (await sessionFetch(missingDebit.adminCancelPath, walletAdmin.cookie)).json())).toMatchObject({
      state: "unavailable",
      reason_code: "missing_wallet_debit",
    })
    expect((await sessionFetch(missingDebit.adminCancelPath, walletAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Missing debit" }),
    })).status).toBe(400)
  })

  it("handles concurrent Admin/customer cancellation, post-credit recovery, review hold, and customer-initiated refund display (ORDER-20)", async () => {
    const walletRole = await createRoleWithPolicies(`WalletConc-${randomUUID()}`, [
      "order:read",
      ORDER_CANCELLATION_WALLET_POLICY_KEY,
    ])
    const adminA = await createEmailPassAdminSession([walletRole.id], "conc-a")
    const adminB = await createEmailPassAdminSession([walletRole.id], "conc-b")

    // 1. Concurrent Admin & customer cancellation -> exactly 1 credit & 1 cancellation
    const conc = await paidWalletOrder({ stripPaymentCollections: true })
    const [adminResp, customerResp] = await Promise.all([
      sessionFetch(conc.adminCancelPath, adminA.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Admin concurrent cancel" }),
      }),
      storeFetch(conc.storeCancelPath, conc.customerAuth, { reason: "Customer concurrent cancel" }),
    ])
    const statuses = [adminResp.status, customerResp.status].sort()
    expect(statuses[0]).toBe(200)
    expect([200, 400]).toContain(statuses[1])
    expect(await conc.balance()).toBe(AMOUNT)
    expect((await conc.orders.retrieveOrder(conc.orderId)).status).toBe("canceled")
    const cancelCredits = (await conc.ledger()).filter((tx) => tx.reference === "order_cancellation")
    expect(cancelCredits).toHaveLength(1)
    expect(cancelCredits[0].reference_id).toBe(`order_cancellation_refund:${conc.orderId}`)

    // 2. Recovery after credit committed -> preserves Admin A & reason across Admin B recovery
    const rec = await paidWalletOrder({ stripPaymentCollections: true })
    const cancelSpy = jest.spyOn(rec.orders, "cancel").mockRejectedValueOnce(new Error("Simulated cancel crash"))
    try {
      const failRes = await sessionFetch(rec.adminCancelPath, adminA.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Admin A recovery reason" }),
      })
      expect(failRes.status).toBeGreaterThanOrEqual(400)
    } finally {
      cancelSpy.mockRestore()
    }
    expect(await rec.balance()).toBe(AMOUNT)
    expect((await (await sessionFetch(rec.walletRefundPath, adminB.cookie)).json()).wallet_refund).toBeNull()

    const eligRec = await sessionFetch(rec.adminCancelPath, adminB.cookie)
    expect(eligRec.status).toBe(200)
    expect(await eligRec.json()).toMatchObject({
      state: "recoverable",
      can_resume: true,
      payment_source: "store_credit",
      audit: {
        initiated_by_actor_type: "admin",
        initiated_by_actor_id: adminA.id,
        reason: "Admin A recovery reason",
      },
    })

    const resumed = await sessionFetch(rec.adminCancelPath, adminB.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Admin B attempt to overwrite" }),
    })
    expect(resumed.status).toBe(200)
    expect(await resumed.json()).toMatchObject({
      recovered: true,
      payment_source: "store_credit",
      audit: {
        status: "completed",
        initiated_by_actor_type: "admin",
        initiated_by_actor_id: adminA.id,
        reason: "Admin A recovery reason",
      },
    })
    expect(await rec.balance()).toBe(AMOUNT)

    // 3. Pre-credit failure enters requires_review and omits completed wallet_refund
    const rev = await paidWalletOrder()
    const creditFailSpy = jest.spyOn(rev.storeCredit, "creditAccounts").mockRejectedValueOnce(new Error("Pre-credit failure"))
    try {
      const errRes = await sessionFetch(rev.adminCancelPath, adminA.cookie, {
        method: "POST",
        body: JSON.stringify({ reason: "Will fail pre-credit" }),
      })
      expect(errRes.status).toBe(409)
    } finally {
      creditFailSpy.mockRestore()
    }
    expect((await (await sessionFetch(rev.adminCancelPath, adminA.cookie)).json())).toMatchObject({
      state: "requires_review",
      can_cancel: false,
      can_resume: false,
    })
    expect((await (await sessionFetch(rev.walletRefundPath, adminA.cookie)).json()).wallet_refund).toBeNull()
    expect((await sessionFetch(rev.adminCancelPath, adminB.cookie, {
      method: "POST",
      body: JSON.stringify({ reason: "Retry blocked" }),
    })).status).toBe(409)

    // 4. Customer-initiated wallet-paid cancellation shows verified refund with customer actor
    const custCancel = await paidWalletOrder({ stripPaymentCollections: true })
    expect((await storeFetch(custCancel.storeCancelPath, custCancel.customerAuth, {
      reason: "Customer changed mind",
    })).status).toBe(200)
    const custRefundRes = await sessionFetch(custCancel.walletRefundPath, adminA.cookie)
    expect(custRefundRes.status).toBe(200)
    expect(await custRefundRes.json()).toMatchObject({
      order_id: custCancel.orderId,
      payment_source: "store_credit",
      wallet_refund: {
        status: "completed",
        payment_source: "store_credit",
        amount: AMOUNT,
        currency_code: "irr",
        initiated_by_actor_type: "customer",
        initiated_by_actor_id: custCancel.customer.id,
        reason: "Customer changed mind",
      },
    })
  })
})
