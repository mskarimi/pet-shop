import { randomUUID } from "node:crypto"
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

import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { ORDER_CANCELLATION_MODULE } from "../../src/modules/order-cancellation"
import type OrderCancellationService from "../../src/modules/order-cancellation/service"
import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import SepPaymentProvider from "../../src/modules/payment-sep/provider"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(120_000)
const amount = 50_000

describe("SEP cancellation through Store and Admin routes", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let publishableKey: string
  let regionId: string
  let salesChannelId: string
  let freeShippingOptionId: string
  let adminToken: string
  let operatorId: string

  function token(id: string, type: "customer" | "user") {
    return generateJwtToken(
      {
        actor_id: id,
        actor_type: type,
        auth_identity_id: randomUUID(),
        ...(type === "user" ? { app_metadata: { roles: ["role_super_admin"] } } : {}),
      },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
  }

  beforeAll(async () => {
    app = await startSepTestApp()
    const { container } = app
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: { regions: [{ name: `SEP cancellation ${randomUUID()}`, currency_code: "irr", payment_providers: [SEP_PROVIDER_ID] }] },
    })
    regionId = region.id
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({ name: `SEP cancellation ${randomUUID()}` })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: "SEP cancellation fixture", type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token
    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `SEP cancel loc ${randomUUID()}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: location.id, add: [salesChannelId] },
    })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `SEP cancel profile ${randomUUID()}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `SEP cancel set ${randomUUID()}`, type: "shipping",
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
          name: `SEP cancel zone ${randomUUID()}`,
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [{ type: "country", country_code: "ir" }],
        }],
      },
    })
    const { result: [shippingOption] } = await createShippingOptionsWorkflow(container).run({
      input: [{
        name: "Manual test shipping",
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
    const actor = await container.resolve(Modules.USER).createUsers({ email: `sep-admin-${randomUUID()}@example.test` })
    operatorId = actor.id
    adminToken = token(actor.id, "user")
  })

  afterAll(async () => { await app?.shutdown() })

  function request(path: string, auth?: string, body?: Record<string, unknown>) {
    return fetch(app.baseUrl + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json", "x-publishable-api-key": publishableKey,
        ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  }

  async function paidSep(pastFollowUp = false) {
    const { container } = app
    const email = `sep-cancel-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
    const auth = token(customer.id, "customer")
    const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
    const wallet = await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
    const cartService = container.resolve(Modules.CART)
    const cart = await cartService.createCarts({
      customer_id: customer.id, email, region_id: regionId, sales_channel_id: salesChannelId, currency_code: "irr",
      shipping_address: { address_1: "Test address", country_code: "ir" },
      items: [{ title: "SEP cancellation", quantity: 1, unit_price: amount, requires_shipping: false }],
    })
    await cartService.addShippingMethods(cart.id, [{ name: "Manual test shipping", shipping_option_id: freeShippingOptionId, amount: 0 }])
    const refresh = await request(`/store/carts/${cart.id}/refresh-pricing`, auth, {})
    expect(refresh.status).toBe(200)
    const { quote_revision } = await refresh.json()
    const initiation = await request(`/store/carts/${cart.id}/sep-payment`, auth, { quote_revision })
    expect(initiation.status).toBe(200)
    const { result_id: id, payment_url: link } = await initiation.json()
    const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
    expect(payment.status).toBe(303)

    const admissions = checkoutAdmissions(container)
    const [fixture] = await admissions.listSepGatewayFixtures({ attempt_id: id })
    const paidAt = pastFollowUp ? new Date(Date.now() - 25 * 60 * 60_000) : fixture.paid_at!
    const verifyAt = new Date(paidAt.getTime() + 60_000)
    if (pastFollowUp) {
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
    if (pastFollowUp) {
      await reconcileFixtureSep(container, id, attempt.follow_up_due_at!)
      attempt = await admissions.retrieveCheckoutAdmission(id)
      await reconcileFixtureSep(container, id, attempt.next_check_at!)
      attempt = await admissions.retrieveCheckoutAdmission(id)
      expect(attempt.follow_up_passed_at).toBeTruthy()
    }
    const orderId = attempt.order_id!
    const paymentId = attempt.payment_id!
    const cancellationPath = `/store/orders/${orderId}/cancel-to-wallet`
    const cancellations = container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
    return {
      admissions, attempt, orderId, paymentId, auth, wallet, storeCredit, cancellationPath,
      orders: container.resolve(Modules.ORDER),
      payments: container.resolve(Modules.PAYMENT),
      read: (customerToken = auth) => request(cancellationPath, customerToken),
      cancel: (customerToken = auth) => request(cancellationPath, customerToken, {}),
      audit: () => cancellations.listOrderCancellations({ order_id: orderId }),
      ledger: () => storeCredit.listAccountTransactions({ account_id: wallet.id }),
      balance: async () => Number((await storeCredit.retrieveAccountStats({ account_id: wallet.id })).balance),
    }
  }

  async function snapshot(fixture: Awaited<ReturnType<typeof paidSep>>) {
    const order = await fixture.orders.retrieveOrder(fixture.orderId, { relations: ["items", "transactions"] })
    const payment = await fixture.payments.retrievePayment(fixture.paymentId, { relations: ["captures", "refunds"] })
    const sortIds = (records: { id?: string }[] | undefined) => (records ?? []).map(({ id }) => id).sort()
    return {
      status: order.status, canceled_at: order.canceled_at, metadata: order.metadata, updated_at: order.updated_at,
      captures: sortIds(payment.captures), refunds: sortIds(payment.refunds), transactions: sortIds(order.transactions),
      ledger: sortIds(await fixture.ledger()), audit: sortIds(await fixture.audit()), balance: await fixture.balance(),
    }
  }

  async function fulfillmentFixture(orderId: string) {
    const { container } = app
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const order = await container.resolve(Modules.ORDER).retrieveOrder(orderId, { relations: ["items"] })
    const profile = await fulfillment.createShippingProfiles({ name: `SEP ${randomUUID()}`, type: "default" })
    const set = await fulfillment.createFulfillmentSets({ name: `SEP ${randomUUID()}`, type: "shipping" })
    const zone = await fulfillment.createServiceZones({
      name: `Fixture zone ${randomUUID()}`, fulfillment_set_id: set.id, geo_zones: [{ type: "country", country_code: "ir" }],
    })
    const location = await container.resolve(Modules.STOCK_LOCATION).createStockLocations({ name: `SEP warehouse ${randomUUID()}` })
    const option = await fulfillment.createShippingOptions({
      name: "Fixture fulfillment", price_type: "flat", service_zone_id: zone.id, shipping_profile_id: profile.id,
      provider_id: "manual_manual", type: { label: "Fixture", description: "Fixture", code: "fixture" },
    })
    const item = { id: order.items![0].id, quantity: 1 }
    const path = `/admin/orders/${orderId}/fulfillments`
    return {
      fulfillment, item,
      create: () => request(path, adminToken, { items: [item], location_id: location.id, shipping_option_id: option.id }),
      cancel: (id: string) => request(`${path}/${id}/cancel`, adminToken, {}),
      links: async () => (await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "order_fulfillment", filters: { order_id: orderId }, fields: ["fulfillment_id"],
      })).data,
    }
  }

  it("rejects a stale Store cancellation after fulfillment wins and rechecks after fulfillment cancellation", async () => {
    const fixture = await paidSep(true)
    const dispatch = await fulfillmentFixture(fixture.orderId)
    expect(await (await fixture.read()).json()).toEqual({ eligible: true })
    let entered!: () => void
    let release!: () => void
    const reached = new Promise<void>((resolve) => { entered = resolve })
    const gate = new Promise<void>((resolve) => { release = resolve })
    const createNative = dispatch.fulfillment.createFulfillment.bind(dispatch.fulfillment)
    const create = jest.spyOn(dispatch.fulfillment, "createFulfillment").mockImplementationOnce(async (...args) => {
      entered()
      await gate
      return createNative(...args)
    })
    const fulfillment = dispatch.create()
    let cancellation: Promise<Response> | undefined
    try {
      await Promise.race([reached, fulfillment.then(() => { throw new Error("Fulfillment returned before the module call") })])
      cancellation = fixture.cancel()
    } finally {
      release()
      await fulfillment
      create.mockRestore()
    }
    expect((await fulfillment).status).toBe(200)
    expect((await cancellation)?.status).toBe(400)
    expect(await fixture.audit()).toHaveLength(0)
    expect(await fixture.ledger()).toHaveLength(0)
    expect(await (await fixture.read()).json()).toEqual({ eligible: false })
    const [link] = await dispatch.links()
    expect((await dispatch.cancel(link.fulfillment_id)).status).toBe(200)
    expect(await dispatch.fulfillment.retrieveFulfillment(link.fulfillment_id)).toMatchObject({ canceled_at: expect.any(Date) })
    expect(await (await fixture.read()).json()).toEqual({ eligible: true })

    await fixture.orders.registerFulfillment({ order_id: fixture.orderId, items: [dispatch.item] })
    expect(await (await fixture.read()).json()).toEqual({ eligible: false })
    expect((await fixture.cancel()).status).toBe(400)
    expect(await fixture.audit()).toHaveLength(0)
    expect(await fixture.ledger()).toHaveLength(0)
  })

  it("prevents fulfillment creation when an eligible cancellation wins the settlement lock", async () => {
    const fixture = await paidSep(true)
    const dispatch = await fulfillmentFixture(fixture.orderId)
    expect(await (await fixture.read()).json()).toEqual({ eligible: true })
    let entered!: () => void
    let release!: () => void
    const reached = new Promise<void>((resolve) => { entered = resolve })
    const gate = new Promise<void>((resolve) => { release = resolve })
    const creditAccounts = fixture.storeCredit.creditAccounts.bind(fixture.storeCredit)
    const credit = jest.spyOn(fixture.storeCredit, "creditAccounts").mockImplementationOnce(async (...args) => {
      entered()
      await gate
      return creditAccounts(...args)
    })
    const create = jest.spyOn(dispatch.fulfillment, "createFulfillment")
    const cancellation = fixture.cancel()
    let fulfillment: Promise<Response> | undefined
    try {
      await Promise.race([reached, cancellation.then(() => { throw new Error("Cancellation returned before the ledger call") })])
      fulfillment = dispatch.create()
    } finally {
      release()
      await cancellation
      credit.mockRestore()
    }
    try {
      expect((await cancellation).status).toBe(200)
      expect((await fulfillment)?.status).toBe(409)
      expect(create).not.toHaveBeenCalled()
      expect(await dispatch.links()).toHaveLength(0)
      expect(await fixture.ledger()).toHaveLength(1)
      expect(await fixture.balance()).toBe(amount)
      expect(await fixture.audit()).toEqual([expect.objectContaining({ status: "completed" })])
      expect((await fixture.orders.retrieveOrder(fixture.orderId)).status).toBe("canceled")
    } finally {
      create.mockRestore()
    }
  })

  it("keeps an interruption before the ledger write in review across retries", async () => {
    const fixture = await paidSep()
    expect(await (await fixture.read()).json()).toEqual({ eligible: true })
    const before = await snapshot(fixture)
    const credit = jest.spyOn(fixture.storeCredit, "creditAccounts").mockRejectedValueOnce(new Error("stop before ledger write"))
    try {
      expect((await fixture.cancel()).status).toBe(409)
      expect((await fixture.cancel()).status).toBe(409)
      expect(credit).toHaveBeenCalledTimes(1)
    } finally {
      credit.mockRestore()
    }

    const [audit, duplicate] = await fixture.audit()
    expect(duplicate).toBeUndefined()
    expect(audit).toMatchObject({
      status: "failed", store_credit_account_id: fixture.wallet.id, store_credit_transaction_id: null,
      ledger_reference_id: `order_cancellation_refund:${fixture.orderId}`,
    })
    expect(Number(audit.amount)).toBe(amount)
    expect(await (await fixture.read()).json()).toEqual({ eligible: false })
    expect(await snapshot(fixture)).toEqual({ ...before, audit: [audit.id] })
  })

  it("commits only the customer wallet credit when native cancellation and refund contend", async () => {
    const fixture = await paidSep()
    let reachedCredit!: () => void
    let releaseCredit!: () => void
    const reached = new Promise<void>((resolve) => { reachedCredit = resolve })
    const gate = new Promise<void>((resolve) => { releaseCredit = resolve })
    const creditAccounts = fixture.storeCredit.creditAccounts.bind(fixture.storeCredit)
    const credit = jest.spyOn(fixture.storeCredit, "creditAccounts").mockImplementationOnce(async (...args) => {
      reachedCredit()
      await gate
      return creditAccounts(...args)
    })
    const cancellation = fixture.cancel()
    let adminCancel: Promise<Response> | undefined
    try {
      await Promise.race([reached, cancellation.then(() => { throw new Error("Cancellation returned before credit") })])
      adminCancel = request(`/admin/orders/${fixture.orderId}/cancel`, adminToken, {})
      expect((await request(`/admin/payments/${fixture.paymentId}/refund`, adminToken, { amount })).status).toBe(400)
      const [pending] = await fixture.audit()
      expect(pending).toMatchObject({ status: "pending", store_credit_account_id: fixture.wallet.id })
      expect(await fixture.ledger()).toHaveLength(0)
      expect((await fixture.orders.retrieveOrder(fixture.orderId)).status).not.toBe("canceled")
    } finally {
      releaseCredit()
      await cancellation
      credit.mockRestore()
    }

    expect((await adminCancel)?.status).toBe(400)
    const result = await cancellation
    expect(result.status).toBe(200)
    const [entry, extra] = await fixture.ledger()
    expect(extra).toBeUndefined()
    expect(entry).toMatchObject({
      type: "credit", reference: "order_cancellation", reference_id: `order_cancellation_refund:${fixture.orderId}`,
    })
    expect(Number(entry.amount)).toBe(amount)
    expect(await result.json()).toMatchObject({ payment_source: "sep", store_credit: { transaction_id: entry.id } })
    const replay = await fixture.cancel()
    expect(replay.status).toBe(200)
    expect(await replay.json()).toMatchObject({ already_processed: true, store_credit: { transaction_id: entry.id } })
    expect(await fixture.audit()).toEqual([expect.objectContaining({ status: "completed", store_credit_transaction_id: entry.id })])
    expect(await fixture.balance()).toBe(amount)
    expect((await fixture.orders.retrieveOrder(fixture.orderId)).status).toBe("canceled")
    expect((await fixture.payments.retrievePayment(fixture.paymentId, { relations: ["refunds"] })).refunds).toHaveLength(0)
  })

  it("reconciles only an exact persisted cancellation through Admin, including concurrent replay", async () => {
    const fixture = await paidSep()
    const path = `/admin/orders/${fixture.orderId}/sep-shipment`
    const action = { action: "reconcile_settlement", reason: "Check original cancellation credit" }
    expect((await request(path, fixture.auth, action)).status).toBe(401)
    const previous = process.env.SEP_EVIDENCE_OPERATOR_IDS
    try {
      process.env.SEP_EVIDENCE_OPERATOR_IDS = ""
      expect((await request(path, adminToken, action)).status).toBe(403)
      process.env.SEP_EVIDENCE_OPERATOR_IDS = operatorId
      expect((await fixture.cancel()).status).toBe(200)
      const [audit] = await fixture.audit()
      const [entry] = await fixture.ledger()
      const service = app.container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
      await service.updateOrderCancellations({ id: audit.id, status: "failed", store_credit_transaction_id: "unrelated" })
      expect((await request(path, adminToken, action)).status).toBe(409)
      expect((await fixture.audit())[0].status).toBe("failed")
      await service.updateOrderCancellations({ id: audit.id, store_credit_transaction_id: null })
      const before = await snapshot(fixture)
      const results = await Promise.all([request(path, adminToken, action), request(path, adminToken, action)])
      expect(results.map(({ status }) => status)).toEqual([204, 204])
      const after = await snapshot(fixture)
      expect(after).toEqual(before)
      expect((await fixture.audit())[0]).toMatchObject({ status: "completed", store_credit_transaction_id: entry.id })
      const projection = await (await request(path, adminToken)).json()
      expect(projection).toMatchObject({
        eligible: false, reason: "settlement",
        operator_evidence: { settlement_checks: [
          { actor_id: operatorId, outcome: "held" },
          { actor_id: operatorId, outcome: "matched", references: { ledger_transaction_id: entry.id } },
        ] },
      })
    } finally {
      if (previous === undefined) delete process.env.SEP_EVIDENCE_OPERATOR_IDS
      else process.env.SEP_EVIDENCE_OPERATOR_IDS = previous
    }
  })

  it.each(["mixed", "disputed", "refunded", "fulfilled"] as const)("denies %s orders through both Store operations", async (state) => {
    const fixture = await paidSep()
    expect(await (await fixture.read()).json()).toEqual({ eligible: true })
    // Set up persisted ineligible historical states, then exercise both application routes.
    if (state === "mixed") {
      await fixture.orders.createOrderCreditLines([{
        order_id: fixture.orderId, reference: "store-credit", reference_id: randomUUID(), amount: 1,
      }])
    } else if (state === "disputed") {
      await fixture.admissions.updateCheckoutAdmissions({ id: fixture.attempt.id, gateway_disputed_at: new Date() })
    } else if (state === "refunded") {
      // Simulate a historical external refund while persisting the real Medusa refund row.
      const provider = jest.spyOn(SepPaymentProvider.prototype, "refundPayment").mockImplementationOnce(
        async () => ({ data: {} }) as never,
      )
      try {
        await fixture.payments.refundPayment({ payment_id: fixture.paymentId, amount })
      } finally {
        provider.mockRestore()
      }
    } else {
      const order = await fixture.orders.retrieveOrder(fixture.orderId, { relations: ["items"] })
      await fixture.orders.registerFulfillment({ order_id: order.id, items: [{ id: order.items![0].id, quantity: 1 }] })
    }

    const before = await snapshot(fixture)
    const eligibility = await fixture.read()
    expect(eligibility.status).toBe(200)
    expect(await eligibility.json()).toEqual({ eligible: false })
    const mutation = await fixture.cancel()
    expect(mutation.status).toBe(400)
    expect(await mutation.json()).toMatchObject({ type: "invalid_data" })
    expect(await snapshot(fixture)).toEqual(before)
    expect(await fixture.ledger()).toHaveLength(0)
    expect(await fixture.audit()).toHaveLength(0)
  })

  it("rejects anonymous requests and another customer's requests without side effects", async () => {
    const fixture = await paidSep()
    const customer = await app.container.resolve(Modules.CUSTOMER).createCustomers({ email: `sep-other-${randomUUID()}@example.test` })
    const auth = token(customer.id, "customer")
    const before = await snapshot(fixture)
    expect((await request(fixture.cancellationPath)).status).toBe(401)
    expect((await request(fixture.cancellationPath, undefined, {})).status).toBe(401)
    for (const denied of [await fixture.read(auth), await fixture.cancel(auth)]) {
      expect(denied.status).toBe(400)
      expect(await denied.json()).toMatchObject({ type: "not_allowed" })
    }
    expect(await snapshot(fixture)).toEqual(before)
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "order_cart", fields: ["order_id"], filters: { cart_id: fixture.attempt.cart_id },
    })
    expect(data.map(({ order_id }) => order_id)).toEqual([fixture.orderId])
  })
})
