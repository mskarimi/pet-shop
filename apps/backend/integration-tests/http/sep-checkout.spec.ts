import { SepGatewayError } from "../../src/modules/payment-sep/jibimo-client"
import { reconcileFixtureSep, SEP_RETRY_LIMIT } from "../../src/workflows/cart/reconcile-fixture-sep"
import { runSepReconciliation } from "../../src/jobs/reconcile-sep"
import { execFile, spawn } from "node:child_process"
import { createServer } from "node:net"
import { promisify } from "node:util"
import { randomUUID } from "node:crypto"
import { setTimeout as wait } from "node:timers/promises"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import {
  createFulfillmentWorkflowId, createOrderFulfillmentWorkflowId, createOrderShipmentWorkflowId,
  createShipmentWorkflowId, updateFulfillmentWorkflowId,
  capturePaymentWorkflow, completeCartWorkflow, createApiKeysWorkflow, createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow, createRegionsWorkflow, createServiceZonesWorkflow, createShippingOptionsWorkflow,
  createShippingProfilesWorkflow, createStockLocationsWorkflow, linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow, updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"

import { ORDER_CANCELLATION_MODULE } from "../../src/modules/order-cancellation"
import type OrderCancellationService from "../../src/modules/order-cancellation/service"
import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import { checkoutAdmissions, checkoutOwner, withCartAdmission } from "../../src/workflows/cart/admission"
import { completeVerifiedSepWorkflow } from "../../src/workflows/cart/complete-verified-sep"
import { loadSepCart, sepPurchaseSnapshot } from "../../src/workflows/cart/sep-purchase"
import { dispatchOrderFulfillmentWorkflow, dispatchOrderShipmentWorkflow } from "../../src/workflows/order/dispatch"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(120_000)

const amount = 50_000

describe("SEP checkout at Medusa Store and Admin boundaries", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let regionId: string
  let salesChannelId: string
  let publishableKey: string
  let freeShippingOptionId: string
  let serviceZoneId: string

  beforeAll(async () => {
    app = await startSepTestApp()
    const { container } = app
    const suffix = randomUUID()
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: { regions: [{ name: `SEP fixture ${suffix}`, currency_code: "irr" }] },
    })
    regionId = region.id
    await updateRegionsWorkflow(container).run({
      input: { selector: { id: regionId }, update: { payment_providers: [SEP_PROVIDER_ID] } },
    })
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({ name: `SEP fixtures ${suffix}` })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: "SEP fixture", type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token
    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `SEP fixture loc ${suffix}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: [salesChannelId] } })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `SEP fixture profile ${suffix}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `SEP fixture set ${suffix}`, type: "shipping",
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
          name: `SEP fixture zone ${suffix}`,
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [{ type: "country", country_code: "ir" }],
        }],
      },
    })
    serviceZoneId = zone.id
    const { result: [shippingOption] } = await createShippingOptionsWorkflow(container).run({
      input: [{
        name: "Manual test shipping",
        price_type: "flat",
        service_zone_id: zone.id,
        shipping_profile_id: profile.id,
        provider_id: "manual_manual",
        type: { label: "Manual", description: "Manual", code: `manual-${suffix}` },
        prices: [{ region_id: regionId, amount: 0 }],
        rules: [],
      }],
    })
    freeShippingOptionId = shippingOption.id
  })

  afterAll(async () => { await app?.shutdown() })

  async function customerFixture() {
    const suffix = randomUUID()
    const email = `sep-checkout-${suffix}@example.test`
    const customer = await app.container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
    const customerToken = generateJwtToken(
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `fixture-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
    const storeCredit = app.container.resolve<IStoreCreditModuleService>("store_credit")
    const wallet = await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
    await storeCredit.creditAccounts([{ account_id: wallet.id, reference: "test_fixture", reference_id: suffix, amount }])
    return { id: customer.id, email, wallet, storeCredit, token: customerToken }
  }

  async function cartFixture(customer: Awaited<ReturnType<typeof customerFixture>>, quantity = 1) {
    const cartService = app.container.resolve(Modules.CART)
    const cart = await cartService.createCarts({
      customer_id: customer.id, email: customer.email, region_id: regionId, sales_channel_id: salesChannelId, currency_code: "irr",
      shipping_address: { address_1: "Test address", city: "Tehran", country_code: "ir" },
      items: [{ title: "SEP fixture", quantity, unit_price: amount, requires_shipping: false }],
    })
    await cartService.addShippingMethods(cart.id, [{
      name: "Manual test shipping", shipping_option_id: freeShippingOptionId, amount: 0,
    }])
    return cart
  }

  async function post(path: string, body: unknown, token: string) {
    return await fetch(`${app.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-publishable-api-key": publishableKey, Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  }

  async function refreshQuote(cartId: string, token: string) {
    const response = await post(`/store/carts/${cartId}/refresh-pricing`, {}, token)
    expect(response.status).toBe(200)
    const data = await response.json() as { quote_revision: string }
    return data.quote_revision
  }

  async function ordersFor(cartId: string) {
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } })
    return data
  }

  async function startSep(cartId: string, customerId: string) {
    const { container } = app
    const admissions = checkoutAdmissions(container)
    const attempt = await withCartAdmission(container, cartId, async () => {
      const existing = await admissions.activeForCart(cartId)
      if (existing) {
        if (existing.method === "wallet") throw new Error("Wallet owns cart")
        return existing
      }
      if ((await ordersFor(cartId)).length) throw new Error("Cart already completed")
      const cart = await loadSepCart(container, cartId)
      if (!cart || cart.customer_id !== customerId) throw new Error("Invalid fixture cart")
      return await admissions.createCheckoutAdmissions({
        cart_id: cartId, customer_id: customerId, method: "sep", status: "reserved", currency_code: "irr",
        amount, purchase_snapshot: sepPurchaseSnapshot(cart),
      })
    })
    return attempt
  }

  async function attachSepSession(attempt: Awaited<ReturnType<typeof startSep>>) {
    const { container } = app
    const admissions = checkoutAdmissions(container)
    const { result: collection } = await createPaymentCollectionForCartWorkflow(container).run({ input: { cart_id: attempt.cart_id } })
    await admissions.updateCheckoutAdmissions({ id: attempt.id, payment_collection_id: collection.id })
    const { result: session } = await checkoutOwner.run({ id: attempt.id, method: "sep" }, () =>
      createPaymentSessionsWorkflow(container).run({
        input: {
          payment_collection_id: collection.id, provider_id: SEP_PROVIDER_ID, customer_id: attempt.customer_id,
          // This represents hostile session data. The provider must ignore it.
          data: { verify_status: "success", verified_at: new Date().toISOString() },
        },
      }),
    )
    await admissions.updateCheckoutAdmissions({ id: attempt.id, payment_session_id: session.id })
    return { session, collection }
  }

  async function writeTestGatewayEvidence(attemptId: string) {
    const admissions = checkoutAdmissions(app.container)
    await admissions.updateCheckoutAdmissions({
      id: attemptId, status: "verified", verified_amount: amount,
      gateway_transaction_id: randomUUID(), verified_at: new Date(),
    })
  }

  async function restartSepWorker(attemptId: string) {
    await promisify(execFile)("pnpm", ["test:integration:http", "--", "integration-tests/http/restart-worker.spec.ts"], {
      env: { ...process.env, SEP_RESTART_ATTEMPT_ID: attemptId }, timeout: 35_000, maxBuffer: 2 * 1024 * 1024,
    })
  }

  async function recoverSyntheticCheckpoint(attemptId: string) {
    const admissions = checkoutAdmissions(app.container)
    const attempt = await admissions.retrieveCheckoutAdmission(attemptId)
    await admissions.updateCheckoutAdmissions({
      id: attemptId, next_check_at: attempt.verified_at,
      follow_up_due_at: new Date(attempt.verified_at!.getTime() + 24 * 60 * 60_000),
    })
    await restartSepWorker(attemptId)
  }

  async function withSettlementOperator(
    attemptId: string, customerToken: string,
    action: "reconcile_unapplied_payment" | "reconcile_incomplete_capture",
    run: (check: () => Promise<Response>, history: () => Promise<Response>, adminToken: string, actorId: string) => Promise<void>,
  ) {
    const users = app.container.resolve(Modules.USER)
    const [actor, other] = await users.createUsers([
      { email: `sep-operator-${randomUUID()}@example.test` },
      { email: `sep-unlisted-${randomUUID()}@example.test` },
    ])
    const token = (id: string) => generateJwtToken(
      { actor_id: id, actor_type: "user", auth_identity_id: "test-user" },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
    const path = `/admin/sep-attempts/${attemptId}/settlement-reconciliation`
    const input = { action, reason: "Inspect original settlement records" }
    const adminToken = token(actor.id)
    const previous = process.env.SEP_EVIDENCE_OPERATOR_IDS
    process.env.SEP_EVIDENCE_OPERATOR_IDS = actor.id
    try {
      const history = (jwt?: string) => fetch(app.baseUrl + path, {
        headers: jwt ? { Authorization: `Bearer ${jwt}` } : {},
      })
      const denials = await Promise.all([
        fetch(app.baseUrl + path, { method: "POST" }), post(path, input, customerToken),
        post(path, input, token(other.id)), history(), history(customerToken), history(token(other.id)),
      ])
      expect(denials.map(({ status }) => status)).toEqual([401, 401, 403, 401, 401, 403])
      expect((await post(path, { ...input, verified: true, evidence_reference: "operator-claim" }, adminToken)).status).toBe(400)
      expect(await (await history(adminToken)).json()).toEqual({ attempt_id: attemptId, checks: [] })
      await run(() => post(path, input, adminToken), () => history(adminToken), adminToken, actor.id)
    } finally {
      if (previous === undefined) delete process.env.SEP_EVIDENCE_OPERATOR_IDS
      else process.env.SEP_EVIDENCE_OPERATOR_IDS = previous
    }
  }

  async function settlementRecords(
    customer: Awaited<ReturnType<typeof customerFixture>>, collectionId: string, cartId: string, orderId?: string,
  ) {
    const collection = await app.container.resolve(Modules.PAYMENT).retrievePaymentCollection(collectionId, {
      relations: ["payments", "payments.captures", "payments.refunds"],
    })
    const order = orderId ? await app.container.resolve(Modules.ORDER).retrieveOrder(orderId, { relations: ["transactions"] }) : null
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const fulfillments = orderId ? (await query.graph({
      entity: "order", filters: { id: orderId }, fields: ["id", "fulfillments.id", "fulfillments.shipped_at"],
    })).data[0]?.fulfillments : []
    return {
      collection, order, fulfillments, orderLinks: await ordersFor(cartId),
      ledger: await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id }),
      wallet: await customer.storeCredit.retrieveAccountStats({ account_id: customer.wallet.id }),
    }
  }

  it("audits only an original unapplied SEP credit through Admin", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const attempt = await startSep(cart.id, customer.id)
    const { collection } = await attachSepSession(attempt)
    const admissions = checkoutAdmissions(app.container)
    await writeTestGatewayEvidence(attempt.id)
    await admissions.updateCheckoutAdmissions({
      id: attempt.id, status: "review", wallet_account_id: customer.wallet.id, next_check_at: null,
    })
    const snapshot = () => settlementRecords(customer, collection.id, cart.id)
    await withSettlementOperator(attempt.id, customer.token, "reconcile_unapplied_payment", async (check, history, _token, actorId) => {
      const missing = await snapshot()
      expect((await check()).status).toBe(409)
      expect(await snapshot()).toEqual(missing)

      const [credit] = await customer.storeCredit.creditAccounts([{
        account_id: customer.wallet.id, reference: "sep_unapplied_payment", reference_id: attempt.id, amount,
      }])
      await admissions.updateCheckoutAdmissions({ id: attempt.id, wallet_credit_transaction_id: "scat_conflicting" })
      const before = await snapshot()
      expect((await check()).status).toBe(409)
      expect(await snapshot()).toEqual(before)
      await admissions.updateCheckoutAdmissions({
        id: attempt.id, wallet_credit_transaction_id: null,
        gateway_evidence: {
          operation: "inquire", observed_at: new Date().toISOString(), http_status: 200,
          status: 1, state: 100, trx: "other-trx", amount, terminal: null,
        },
      })
      expect((await check()).status).toBe(409)
      expect(await snapshot()).toEqual(before)
      await admissions.updateCheckoutAdmissions({ id: attempt.id, gateway_evidence: null })
      const { operator_evidence: _audit, updated_at: _updated, ...operational } = await admissions.retrieveCheckoutAdmission(attempt.id)
      expect((await Promise.all([check(), check()])).map(({ status }) => status)).toEqual([204, 204])
      expect((await check()).status).toBe(204)
      expect(await snapshot()).toEqual(before)
      const { operator_evidence: _recorded, updated_at: _after, ...after } = await admissions.retrieveCheckoutAdmission(attempt.id)
      expect(after).toEqual(operational)
      const { checks } = await (await history()).json()
      expect(checks.map(({ outcome }) => outcome)).toEqual(["held", "held", "held", "matched"])
      expect(checks[3]).toMatchObject({
        action: "reconcile_unapplied_payment", actor_id: actorId, at: expect.any(String),
        reason: "Inspect original settlement records",
        references: {
          attempt_id: attempt.id, gateway_transaction_id: operational.gateway_transaction_id,
          wallet_account_id: customer.wallet.id, ledger_reference_id: attempt.id, ledger_transaction_id: credit.id,
        },
      })
    })
  })

  it("audits only a complete SEP capture and matching order accounting through Admin", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const attempt = await startSep(cart.id, customer.id)
    const { collection } = await attachSepSession(attempt)
    await writeTestGatewayEvidence(attempt.id)
    const owner = { id: attempt.id, method: "sep" } as const
    await checkoutOwner.run(owner, () => completeCartWorkflow(app.container).run({ input: { id: cart.id } }))
    const [{ order_id: orderId }] = await ordersFor(cart.id)
    const payments = app.container.resolve(Modules.PAYMENT)
    const { payments: [payment] = [] } = await payments.retrievePaymentCollection(collection.id, { relations: ["payments"] })
    const admissions = checkoutAdmissions(app.container)
    await admissions.updateCheckoutAdmissions({ id: attempt.id, order_id: orderId, payment_id: payment.id })
    const captured = await checkoutOwner.run(owner, () => payments.capturePayment({ payment_id: payment.id, amount }))
    const captureId = captured.captures![0].id
    await admissions.updateCheckoutAdmissions({ id: attempt.id, status: "review", next_check_at: null })
    const orders = app.container.resolve(Modules.ORDER)
    const snapshot = () => settlementRecords(customer, collection.id, cart.id, orderId)
    await withSettlementOperator(attempt.id, customer.token, "reconcile_incomplete_capture", async (check, history, adminToken, actorId) => {
      const before = await snapshot()
      expect((await check()).status).toBe(409)
      expect(await snapshot()).toEqual(before)
      const [entry] = await orders.addOrderTransactions([{
        order_id: orderId, amount, currency_code: "irr", reference: "capture", reference_id: captureId,
      }])
      await admissions.updateCheckoutAdmissions({ id: attempt.id, payment_id: "pay_unrelated" })
      const complete = await snapshot()
      expect((await check()).status).toBe(409)
      expect(await snapshot()).toEqual(complete)
      await admissions.updateCheckoutAdmissions({ id: attempt.id, payment_id: payment.id })
      const { operator_evidence: _audit, updated_at: _before, ...operational } = await admissions.retrieveCheckoutAdmission(attempt.id)
      expect((await Promise.all([check(), check()])).map(({ status }) => status)).toEqual([204, 204])
      expect((await check()).status).toBe(204)
      const shipment = await fetch(`${app.baseUrl}/admin/orders/${orderId}/sep-shipment`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      expect(await shipment.json()).toMatchObject({ sep: true, eligible: false })
      const order = await orders.retrieveOrder(orderId, { relations: ["items"] })
      expect((await post(`/admin/orders/${orderId}/fulfillments`, {
        items: [{ id: order.items![0].id, quantity: 1 }],
      }, adminToken)).status).toBe(400)
      expect(await snapshot()).toEqual(complete)
      const { operator_evidence: _recorded, updated_at: _after, ...after } = await admissions.retrieveCheckoutAdmission(attempt.id)
      expect(after).toEqual(operational)
      const { checks } = await (await history()).json()
      expect(checks.map(({ outcome }) => outcome)).toEqual(["held", "held", "matched"])
      expect(checks[2]).toMatchObject({
        action: "reconcile_incomplete_capture", actor_id: actorId, at: expect.any(String),
        reason: "Inspect original settlement records",
        references: {
          attempt_id: attempt.id, gateway_transaction_id: operational.gateway_transaction_id,
          order_id: orderId, payment_id: payment.id, capture_id: captureId, order_transaction_id: entry.id,
        },
      })
    })
  })

  it("reuses a fixture SEP link and restricts the pending result to its owner", async () => {
    const owner = await customerFixture()
    const other = await customerFixture()
    const cart = await cartFixture(owner)
    const path = `/store/carts/${cart.id}/sep-payment`
    const quote_revision = await refreshQuote(cart.id, owner.token)
    const responses = await Promise.all([post(path, { quote_revision }, owner.token), post(path, { quote_revision }, owner.token)])
    const [first, second] = await Promise.all(responses.map((response) => response.json()))
    expect(responses.map(({ status }) => status)).toEqual([200, 200])
    expect(first).toMatchObject({ status: "ready", result_id: expect.any(String), payment_url: expect.any(String) })
    expect(second).toEqual(first)
    const admissions = checkoutAdmissions(app.container)
    expect(await admissions.listSepGatewayFixtures({ attempt_id: first.result_id })).toHaveLength(1)

    const resultUrl = `${app.baseUrl}/store/payment/results/${first.result_id}`
    const read = (token?: string) => fetch(resultUrl, {
      headers: {
        "x-publishable-api-key": publishableKey,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    })
    const [owned, foreign, anonymous] = await Promise.all([read(owner.token), read(other.token), read()])
    expect([owned.status, foreign.status, anonymous.status]).toEqual([200, 404, 404])
    expect(await owned.json()).toMatchObject({ success: false, status: "pending" })
    for (const denied of [foreign, anonymous]) {
      const payload = await denied.json()
      expect(payload).toMatchObject({ success: false, status: "unknown" })
      expect(payload).not.toHaveProperty("payment")
    }
    const trx = new URL(first.payment_url).pathname.split("/").at(-1)
    const callback = `${app.baseUrl}/payment/gateways/sep/callback?trx=${trx}`
    expect((await fetch(callback, { redirect: "manual" })).status).toBe(302)
    const now = new Date()
    await reconcileFixtureSep(app.container, first.result_id, now)
    const deferred = await admissions.retrieveCheckoutAdmission(first.result_id)
    expect(deferred.next_check_at?.getTime()).toBeGreaterThan(now.getTime())
    expect((await fetch(callback, { redirect: "manual" })).status).toBe(302)
    expect((await admissions.retrieveCheckoutAdmission(first.result_id)).next_check_at).toEqual(deferred.next_check_at)
    expect(await ordersFor(cart.id)).toHaveLength(0)
  })

  it("returns all exact tracking matches and denies access without mutating attempts", async () => {
    const customer = await customerFixture()
    const bank = `000${randomUUID().replace(/-/g, "")}`
    const admissions = checkoutAdmissions(app.container)
    const fixtures = await Promise.all([cartFixture(customer), cartFixture(customer)])
    const attempts: Awaited<ReturnType<typeof admissions.retrieveCheckoutAdmission>>[] = []
    for (const cart of fixtures) {
      const quote_revision = await refreshQuote(cart.id, customer.token)
      const start = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)
      const { result_id: id } = await start.json()
      attempts.push(await admissions.updateCheckoutAdmissions({ id, bank_tracking_code: bank, next_check_at: null }))
    }
    const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-search-${randomUUID()}@example.test` })
    const adminToken = generateJwtToken({ actor_id: admin.id, actor_type: "user", auth_identity_id: "fixture" },
      { secret: "sep-test-jwt", expiresIn: "10m" })
    const search = (value: string, token?: string) => fetch(app.baseUrl + `/admin/sep-attempts?q=${encodeURIComponent(value)}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    })
    expect((await search(bank)).status).toBe(401)
    expect((await search(bank, customer.token)).status).toBe(401)
    const exact = await search(bank, adminToken)
    expect(exact.status).toBe(200)
    expect(await exact.json()).toMatchObject({ next_cursor: null, attempts: [...attempts]
      .sort((left, right) => left.id.localeCompare(right.id))
      .map(({ id }) => ({ attempt_id: id, matched_identifiers: ["bank_tracking_code"] })) })
    expect(await (await search(bank.slice(1), adminToken)).json()).toEqual({ attempts: [], next_cursor: null })
    for (const attempt of attempts) {
      expect(await admissions.retrieveCheckoutAdmission(attempt.id)).toMatchObject({
        status: "reserved", active: true, gateway_retry_count: 0, order_id: null,
      })
      expect(await admissions.listSepGatewayCalls({ attempt_id: attempt.id })).toHaveLength(0)
    }
    expect(await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })).toHaveLength(1)
  })

  it("projects order scoping, failure classification, pagination, and read invariance for Admin payments", async () => {
    const customer = await customerFixture()
    const [cart1, cart2] = await Promise.all([cartFixture(customer), cartFixture(customer)])
    const admissions = checkoutAdmissions(app.container)
    const issuedAt = new Date().toISOString()
    const issuanceFailed = await admissions.createCheckoutAdmissions({
      cart_id: cart1.id, customer_id: customer.id, method: "sep", status: "released", active: false,
      currency_code: "irr", amount: 500_000, store_tracking_code: randomUUID(),
      gateway_evidence: {
        operation: "request", requested_at: issuedAt, observed_at: issuedAt,
        outcome: "rejected", http_status: 401, failure_category: "authentication", request_not_sent: false,
      },
    })
    const genericReleased = await admissions.createCheckoutAdmissions({
      cart_id: cart1.id, customer_id: customer.id, method: "sep", status: "released", active: false,
      currency_code: "irr", amount: 500_000, store_tracking_code: randomUUID(),
    })
    const failedTrx = `00${randomUUID().replace(/-/g, "").slice(0, 12)}`
    const paymentFailed = await admissions.createCheckoutAdmissions({
      cart_id: cart1.id, customer_id: customer.id, method: "sep", status: "released", active: false,
      currency_code: "irr", amount: 500_000, store_tracking_code: randomUUID(),
      gateway_transaction_id: failedTrx, gateway_link: `https://fixture.invalid/pay/${failedTrx}`,
      gateway_evidence: {
        operation: "inquire", requested_at: issuedAt, observed_at: issuedAt,
        state: -3, trx: failedTrx, original_request_closed: true, no_outstanding_payment: true,
      },
    })
    const quote1 = await refreshQuote(cart1.id, customer.token)
    const start1 = await post(`/store/carts/${cart1.id}/sep-payment`, { quote_revision: quote1 }, customer.token)
    expect(start1.status).toBe(200)
    const { result_id: settledId, payment_url: link1 } = await start1.json()
    expect((await fetch(app.baseUrl + new URL(link1).pathname, { method: "POST", redirect: "manual" })).status).toBe(303)
    await reconcileFixtureSep(app.container, settledId, new Date())
    const settled = await admissions.retrieveCheckoutAdmission(settledId)
    expect(settled.order_id).toBeTruthy()

    const quote2 = await refreshQuote(cart2.id, customer.token)
    const start2 = await post(`/store/carts/${cart2.id}/sep-payment`, { quote_revision: quote2 }, customer.token)
    expect(start2.status).toBe(200)
    const { result_id: noOrderId, payment_url: noOrderLink } = await start2.json()
    const noOrderAttempt = await admissions.retrieveCheckoutAdmission(noOrderId)
    expect(noOrderAttempt.order_id).toBeNull()

    const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-admin-pages-${randomUUID()}@example.test` })
    const adminToken = generateJwtToken({ actor_id: admin.id, actor_type: "user", auth_identity_id: "fixture" },
      { secret: "sep-test-jwt", expiresIn: "10m" })
    const getAdmin = (path: string, token?: string) => fetch(app.baseUrl + path, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    })

    expect((await getAdmin(`/admin/sep-attempts/${noOrderId}`)).status).toBe(401)
    expect((await getAdmin(`/admin/sep-attempts/${noOrderId}`, customer.token)).status).toBe(401)
    expect((await getAdmin(`/admin/sep-attempts/ckad_missing_${randomUUID()}`, adminToken)).status).toBe(404)

    const byOrder = await getAdmin(`/admin/sep-attempts?order_id=${encodeURIComponent(settled.order_id!)}`, adminToken)
    expect(byOrder.status).toBe(200)
    const byOrderBody = await byOrder.json()
    expect(byOrderBody.attempts).toHaveLength(1)
    expect(byOrderBody.attempts[0]).toMatchObject({
      attempt_id: settledId, order_id: settled.order_id, outcome: "order_confirmed",
      failure_stage: null, currency_code: "irr",
    })
    expect(typeof byOrderBody.attempts[0].amount).toBe("number")
    expect(byOrderBody.attempts[0].last_activity_at).toBeTruthy()

    const combined = await getAdmin(
      `/admin/sep-attempts?order_id=${encodeURIComponent(settled.order_id!)}&q=${encodeURIComponent(settled.store_tracking_code!)}&outcome=order_confirmed`,
      adminToken,
    )
    expect(combined.status).toBe(200)
    expect((await combined.json()).attempts).toHaveLength(1)
    const combinedMismatch = await getAdmin(
      `/admin/sep-attempts?order_id=${encodeURIComponent(settled.order_id!)}&outcome=failed`,
      adminToken,
    )
    expect((await combinedMismatch.json()).attempts).toHaveLength(0)

    const byCart = await getAdmin(`/admin/sep-attempts?q=${encodeURIComponent(cart1.id)}`, adminToken)
    expect(byCart.status).toBe(200)
    const byCartBody = await byCart.json()
    expect(byCartBody.attempts).toHaveLength(4)
    const byId = new Map<string, Record<string, unknown>>(
      byCartBody.attempts.map((item: { attempt_id: string }) => [item.attempt_id, item]),
    )
    expect(byId.get(issuanceFailed.id)).toMatchObject({
      outcome: "failed", failure_stage: "link_issuance", amount: 500_000, currency_code: "irr", last_activity_at: issuedAt,
    })
    expect(byId.get(genericReleased.id)).toMatchObject({
      outcome: "failed", failure_stage: null, amount: 500_000, currency_code: "irr", last_activity_at: null,
    })
    expect(byId.get(paymentFailed.id)).toMatchObject({
      outcome: "failed", failure_stage: null, trx: failedTrx, amount: 500_000, currency_code: "irr", last_activity_at: issuedAt,
    })

    const firstId = byCartBody.attempts[0].attempt_id as string
    const afterFirst = await getAdmin(`/admin/sep-attempts?q=${encodeURIComponent(cart1.id)}&cursor=${encodeURIComponent(firstId)}`, adminToken)
    expect(afterFirst.status).toBe(200)
    const afterFirstBody = await afterFirst.json()
    expect(afterFirstBody.attempts.map((item: { attempt_id: string }) => item.attempt_id))
      .toEqual(byCartBody.attempts.slice(1).map((item: { attempt_id: string }) => item.attempt_id))

    const issuanceDetail = await (await getAdmin(`/admin/sep-attempts/${issuanceFailed.id}`, adminToken)).json()
    expect(issuanceDetail).toMatchObject({
      attempt_id: issuanceFailed.id, outcome: "failed", failure_stage: "link_issuance",
      creation_failure: {
        http_status: 401, outcome: "rejected", failure_category: "authentication", request_not_sent: false,
      },
      confirmation: null, latest_inquiry: null, history: [], history_total: 0, history_limit: 50,
    })

    const noOrderDetailRes = await getAdmin(`/admin/sep-attempts/${noOrderId}`, adminToken)
    expect(noOrderDetailRes.status).toBe(200)
    const noOrderRaw = await noOrderDetailRes.text()
    expect(noOrderRaw).not.toContain(noOrderLink)
    expect(JSON.parse(noOrderRaw)).toMatchObject({
      attempt_id: noOrderId, order_id: null, outcome: "pending", failure_stage: null,
      creation_failure: null, confirmation: null, latest_inquiry: null, history_total: 0, history_limit: 50,
    })

    const settledDetail = await (await getAdmin(`/admin/sep-attempts/${settledId}`, adminToken)).json()
    expect(settledDetail).toMatchObject({
      attempt_id: settledId, order_id: settled.order_id, outcome: "order_confirmed",
      failure_stage: null, creation_failure: null, history_limit: 50,
    })
    expect(settledDetail.history_total).toBeGreaterThanOrEqual(1)
    expect(settledDetail.last_activity_at).toBeTruthy()

    expect(await admissions.retrieveCheckoutAdmission(noOrderId)).toMatchObject({
      status: "reserved", active: true, order_id: null, gateway_retry_count: 0,
    })
    expect(await admissions.listSepGatewayCalls({ attempt_id: noOrderId })).toHaveLength(0)
    expect(await ordersFor(cart1.id)).toHaveLength(1)
    expect(await ordersFor(cart2.id)).toHaveLength(0)
    expect(await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })).toHaveLength(1)
  })

  it("audits an unknown creation response without releasing or retrying the reservation", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const admissions = checkoutAdmissions(app.container)
    const fault = jest.spyOn(admissions, "createSepGatewayFixtures").mockRejectedValueOnce(new Error("response lost"))
    const previous = process.env.SEP_EVIDENCE_OPERATOR_IDS
    try {
      const storePath = `/store/carts/${cart.id}/sep-payment`
      const quote_revision = await refreshQuote(cart.id, customer.token)
      expect(await (await post(storePath, { quote_revision }, customer.token)).json()).toMatchObject({ status: "pending", payment_url: null })
      const attempt = (await admissions.activeForCart(cart.id))!
      let checkAt = attempt.next_check_at!
      for (let poll = 0; poll <= SEP_RETRY_LIMIT; poll++) {
        await reconcileFixtureSep(app.container, attempt.id, checkAt)
        checkAt = new Date(checkAt.getTime() + 60_000)
      }
      const held = await admissions.retrieveCheckoutAdmission(attempt.id)
      expect(held).toMatchObject({ status: "review", active: true, gateway_transaction_id: null })
      const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-creation-${randomUUID()}@example.test` })
      const auth = generateJwtToken(
        { actor_id: admin.id, actor_type: "user", auth_identity_id: randomUUID() },
        { secret: "sep-test-jwt", expiresIn: "10m" },
      )
      const path = `/admin/sep-attempts/${attempt.id}/creation-evidence`
      const input = { reason: "Requested merchant confirmation", evidence_reference: "fixture_ticket" }
      expect((await post(path, input, customer.token)).status).toBe(401)
      process.env.SEP_EVIDENCE_OPERATOR_IDS = ""
      expect((await post(path, input, auth)).status).toBe(403)
      process.env.SEP_EVIDENCE_OPERATOR_IDS = admin.id
      expect((await post(path, { ...input, release: true }, auth)).status).toBe(400)
      expect((await post(path, input, auth)).status).toBe(204)
      expect((await post(path, input, auth)).status).toBe(204)
      const projection = await fetch(app.baseUrl + path, { headers: { Authorization: `Bearer ${auth}` } })
      expect(projection.status).toBe(200)
      expect(await projection.json()).toMatchObject({
        attempt_id: attempt.id, reason: "unknown_link_creation",
        evidence_references: [{ ...input, actor_id: admin.id, outcome: "held" }],
      })
      expect(await admissions.activeForCart(cart.id)).toMatchObject({
        id: attempt.id, status: "review", gateway_transaction_id: null,
      })
      await post(storePath, {}, customer.token)
      expect(fault).toHaveBeenCalledTimes(1)
      expect(await ordersFor(cart.id)).toHaveLength(0)
    } finally {
      fault.mockRestore()
      if (previous === undefined) delete process.env.SEP_EVIDENCE_OPERATOR_IDS
      else process.env.SEP_EVIDENCE_OPERATOR_IDS = previous
    }
  })

  it("recovers a committed link after an interrupted creation response and hides paused SEP from the region", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const other = await cartFixture(customer)
    const admissions = checkoutAdmissions(app.container)
    const create = admissions.createSepGatewayFixtures.bind(admissions)
    const fault = jest.spyOn(admissions, "createSepGatewayFixtures").mockImplementationOnce((async (input) => {
      await create(input)
      throw new Error("fixture interrupted link response")
    }) as typeof admissions.createSepGatewayFixtures)
    const regionUrl = `${app.baseUrl}/store/payment-providers?region_id=${regionId}`
    const providerList = async () => {
      const response = await fetch(regionUrl, { headers: { "x-publishable-api-key": publishableKey } })
      expect(response.status).toBe(200)
      return response.json()
    }
    const path = `/store/carts/${cart.id}/sep-payment`
    const oldPause = process.env.SEP_ADMISSION_PAUSED
    try {
      expect((await providerList()).payment_providers).toEqual([expect.objectContaining({ id: SEP_PROVIDER_ID })])
      const quote_revision = await refreshQuote(cart.id, customer.token)
      expect(await (await post(path, { quote_revision }, customer.token)).json()).toMatchObject({ status: "pending", payment_url: null })
      const attempt = (await admissions.activeForCart(cart.id))!
      expect(attempt.gateway_request_started_at).not.toBeNull()
      expect(attempt.gateway_transaction_id).toBeNull()
      expect(await admissions.listSepGatewayFixtures({ attempt_id: attempt.id })).toHaveLength(1)
      process.env.SEP_ADMISSION_PAUSED = "true"
      expect(await providerList()).toMatchObject({ payment_providers: [], count: 0 })
      expect((await post(`/store/carts/${other.id}/sep-payment`, {}, customer.token)).status).toBe(409)
      await reconcileFixtureSep(app.container, attempt.id, new Date())
      const recovered = await admissions.retrieveCheckoutAdmission(attempt.id)
      expect(recovered).toMatchObject({
        gateway_transaction_id: expect.any(String), payment_session_id: expect.any(String), gateway_retry_count: 1,
      })
      const response = await post(path, {}, customer.token)
      expect(response.status).toBe(200)
      const resumed = await response.json()
      expect(resumed).toMatchObject({ status: "ready", result_id: attempt.id })
      expect(fault).toHaveBeenCalledTimes(1)
      expect(await ordersFor(cart.id)).toHaveLength(0)
      const paid = await fetch(app.baseUrl + new URL(resumed.payment_url).pathname, { method: "POST", redirect: "manual" })
      expect((await fetch(app.baseUrl + paid.headers.get("location"), { redirect: "manual" })).status).toBe(302)
      await reconcileFixtureSep(app.container, attempt.id, recovered.next_check_at!)
      const applied = await admissions.retrieveCheckoutAdmission(attempt.id)
      expect(applied).toMatchObject({ status: "applied", order_id: expect.any(String) })
      await reconcileFixtureSep(app.container, attempt.id, applied.follow_up_due_at!)
      expect(await admissions.retrieveCheckoutAdmission(attempt.id)).toMatchObject({ follow_up_passed_at: applied.follow_up_due_at })
      expect(await ordersFor(cart.id)).toHaveLength(1)
      expect(await ordersFor(other.id)).toHaveLength(0)
    } finally {
      fault.mockRestore()
      if (oldPause === undefined) delete process.env.SEP_ADMISSION_PAUSED
      else process.env.SEP_ADMISSION_PAUSED = oldPause
    }
  })

  it("recovers the exact Medusa session when binding is interrupted after session creation", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const path = `/store/carts/${cart.id}/sep-payment`
    const admissions = checkoutAdmissions(app.container)
    const update = admissions.updateCheckoutAdmissions.bind(admissions)
    const fault = jest.spyOn(admissions, "updateCheckoutAdmissions").mockImplementation((async (input) => {
      if (!Array.isArray(input) && "payment_session_id" in input && input.payment_session_id) {
        throw new Error("fixture interrupted session binding")
      }
      return update(input)
    }) as typeof admissions.updateCheckoutAdmissions)
    try {
      const quote_revision = await refreshQuote(cart.id, customer.token)
      expect((await post(path, { quote_revision }, customer.token)).status).toBe(500)
    } finally {
      fault.mockRestore()
    }
    const attempt = (await admissions.activeForCart(cart.id))!
    expect(attempt.gateway_transaction_id).toEqual(expect.any(String))
    expect(attempt.payment_session_id).toBeNull()
    const collection = await app.container.resolve(Modules.PAYMENT).retrievePaymentCollection(attempt.payment_collection_id!, {
      relations: ["payment_sessions"],
    })
    expect(collection.payment_sessions).toHaveLength(1)
    const [session] = collection.payment_sessions!
    const retried = await post(path, {}, customer.token)
    expect(retried.status).toBe(200)
    expect(await retried.json()).toMatchObject({ result_id: attempt.id, status: "ready" })
    expect(await admissions.retrieveCheckoutAdmission(attempt.id)).toMatchObject({
      payment_session_id: session.id, gateway_transaction_id: attempt.gateway_transaction_id,
    })
    expect(await admissions.listSepGatewayFixtures({ attempt_id: attempt.id })).toHaveLength(1)
    expect(await ordersFor(cart.id)).toHaveLength(0)
  })

  it("persists retry backoff and exhausts the budget after gateway failures", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const response = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)
    expect(response.status).toBe(200)
    const { result_id: id } = await response.json()
    const admissions = checkoutAdmissions(app.container)
    const fault = jest.spyOn(admissions, "listSepGatewayFixtures").mockRejectedValue(new Error("fixture inquiry unavailable"))
    try {
      let now = new Date()
      for (let retry = 1; retry <= SEP_RETRY_LIMIT; retry++) {
        await reconcileFixtureSep(app.container, id, now)
        const attempt = await admissions.retrieveCheckoutAdmission(id)
        expect(attempt).toMatchObject({ gateway_retry_count: retry, status: "reserved", active: true })
        expect(attempt.next_check_at!.getTime()).toBe(now.getTime() + 60_000)
        await reconcileFixtureSep(app.container, id, now)
        now = attempt.next_check_at!
      }
      await reconcileFixtureSep(app.container, id, now)
      expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({ status: "review", active: true, next_check_at: null })
      expect(fault).toHaveBeenCalledTimes(SEP_RETRY_LIMIT)
      expect(await ordersFor(cart.id)).toHaveLength(0)
      expect(await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })).toHaveLength(1)
    } finally {
      fault.mockRestore()
    }
  })

  it("keeps an unpaid link reserved after polling exhaustion and processes one late callback", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const path = `/store/carts/${cart.id}/sep-payment`
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const { result_id: id, payment_url: link } = await (await post(path, { quote_revision }, customer.token)).json()
    const admissions = checkoutAdmissions(app.container)
    let now = new Date()
    for (let slot = 0; slot < SEP_RETRY_LIMIT; slot++) {
      await reconcileFixtureSep(app.container, id, now)
      now = new Date(now.getTime() + 60_000)
    }
    const before = await admissions.retrieveCheckoutAdmission(id)
    expect(before).toMatchObject({ active: true, status: "reserved", next_check_at: null, gateway_disputed_at: null })
    expect(await (await post(path, {}, customer.token)).json()).toMatchObject({ result_id: id, payment_url: link })
    expect((await post(`/store/carts/${cart.id}/complete-with-store-credit`, {}, customer.token)).status).toBe(409)
    const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
    const callback = app.baseUrl + payment.headers.get("location")
    await Promise.all(Array.from({ length: 5 }, () => fetch(callback, { redirect: "manual" })))
    const callbackTime = new Date()
    await Promise.all([reconcileFixtureSep(app.container, id, callbackTime), reconcileFixtureSep(app.container, id, callbackTime)])
    expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({ status: "applied", gateway_retry_count: SEP_RETRY_LIMIT + 2 })
    expect(await admissions.listSepGatewayCalls({ attempt_id: id, operation: "verify" })).toHaveLength(1)
    expect(await admissions.listSepGatewayFixtures({ attempt_id: id })).toHaveLength(1)
    expect(await ordersFor(cart.id)).toHaveLength(1)
    expect(await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })).toHaveLength(1)
  })


  it("releases the reservation only on closure and no payment for the original fixture request", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const path = `/store/carts/${cart.id}/sep-payment`
    const quote1 = await refreshQuote(cart.id, customer.token)
    const { result_id: id } = await (await post(path, { quote_revision: quote1 }, customer.token)).json()
    const admissions = checkoutAdmissions(app.container)
    const [fixture] = await admissions.listSepGatewayFixtures({ attempt_id: id })
    const now = new Date()
    await reconcileFixtureSep(app.container, id, now)
    expect(await admissions.activeForCart(cart.id)).toMatchObject({ id })
    await admissions.updateSepGatewayFixtures({ id: fixture.id, closed_at: now })
    expect(await (await post(path, {}, customer.token)).json()).toMatchObject({ result_id: id, payment_url: null })
    await reconcileFixtureSep(app.container, id, new Date(now.getTime() + 60_000))
    expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({
      active: false, status: "released", gateway_evidence: {
        trx: fixture.id, original_request_closed: true, no_outstanding_payment: true,
      },
    })
    const quote2 = await refreshQuote(cart.id, customer.token)
    expect(await (await post(path, { quote_revision: quote2 }, customer.token)).json()).toMatchObject({ status: "ready", result_id: expect.not.stringMatching(id) })
    expect(await admissions.listSepGatewayFixtures({ attempt_id: id })).toHaveLength(1)
    expect(await ordersFor(cart.id)).toHaveLength(0)
  })

  it("settles a verified payment on a changed cart once without creating an order", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const response = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)
    expect(response.status).toBe(200)
    const { result_id: id, payment_url: link } = await response.json()
    const admissions = checkoutAdmissions(app.container)
    // Simulate a historical cart mutation that bypassed admission before the guard was installed.
    await app.container.resolve(Modules.CART).addShippingMethods(cart.id, [{ name: "Changed shipping", amount: 100 }])
    const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
    expect(payment.status).toBe(303)
    const callback = await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })
    expect(callback.status).toBe(302)
    await reconcileFixtureSep(app.container, id, new Date())
    const attempt = await admissions.retrieveCheckoutAdmission(id)
    expect(attempt).toMatchObject({
      status: "released", active: false, wallet_account_id: customer.wallet.id, wallet_credit_transaction_id: expect.any(String),
    })
    const read = await fetch(`${app.baseUrl}/store/payment/results/${id}`, {
      headers: { "x-publishable-api-key": publishableKey, Authorization: `Bearer ${customer.token}` },
    })
    expect(await read.json()).toMatchObject({ success: false, status: "wallet_credited" })
    await reconcileFixtureSep(app.container, id, new Date(Date.now() + 60_000))
    const credits = await customer.storeCredit.listAccountTransactions({
      account_id: customer.wallet.id,
    }).then((rows) => rows.filter((row) => row.reference === "sep_unapplied_payment" && row.reference_id === id))
    expect(credits).toHaveLength(1)
    expect(credits[0].id).toBe(attempt.wallet_credit_transaction_id)
    expect(Number(credits[0].amount)).toBe(amount)
    expect(await ordersFor(cart.id)).toHaveLength(0)
  })

  it("credits a distinct verified duplicate and returns the actual completed-cart winner on both retries", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const path = `/store/carts/${cart.id}/sep-payment`
    const walletPath = `/store/carts/${cart.id}/complete-with-store-credit`
    const admissions = checkoutAdmissions(app.container)
    const initiate = async () => {
      const quote_revision = await refreshQuote(cart.id, customer.token)
      const response = await post(path, { quote_revision }, customer.token)
      expect(response.status).toBe(200)
      return response.json() as Promise<{ result_id: string; payment_url: string }>
    }
    const first = await initiate()
    const original = await admissions.retrieveCheckoutAdmission(first.result_id)
    // Fault injection models historical replacement of a still-payable link.
    await admissions.updateCheckoutAdmissions({ id: original.id, active: false, next_check_at: null })
    await app.container.resolve(Modules.PAYMENT).deletePaymentSession(original.payment_session_id!)
    const winner = await initiate()
    expect(winner.result_id).not.toBe(first.result_id)

    const pay = async (link: string, id: string) => {
      const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
      expect(payment.status).toBe(303)
      expect((await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })).status).toBe(302)
      await reconcileFixtureSep(app.container, id, new Date())
    }
    await pay(winner.payment_url, winner.result_id)
    const applied = await admissions.retrieveCheckoutAdmission(winner.result_id)
    expect(applied.status).toBe("applied")
    expect(await ordersFor(cart.id)).toHaveLength(1)

    await admissions.updateCheckoutAdmissions({ id: original.id, active: true })
    await pay(first.payment_url, original.id)
    const duplicate = await admissions.retrieveCheckoutAdmission(original.id)
    expect(duplicate).toMatchObject({ status: "released", active: false, wallet_credit_transaction_id: expect.any(String) })
    const result = { method: "sep", status: "confirmed", order_id: applied.order_id, result_id: winner.result_id }
    for (const retryPath of [path, walletPath]) {
      const response = await post(retryPath, {}, customer.token)
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ checkout_outcome: result })
    }
    const credits = await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })
    expect(credits).toHaveLength(2)
    expect(credits.find((entry) => entry.id === duplicate.wallet_credit_transaction_id)).toMatchObject({
      reference: "sep_unapplied_payment", reference_id: original.id,
    })
    expect(await ordersFor(cart.id)).toHaveLength(1)
    expect(await admissions.listSepGatewayFixtures({ attempt_id: winner.result_id })).toHaveLength(1)
  })

  it.each([4, 5])("recovers or holds verified evidence after %i local failures", async (failures) => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const admissions = checkoutAdmissions(app.container)
    const update = admissions.updateCheckoutAdmissions.bind(admissions)
    const fault = jest.spyOn(admissions, "updateCheckoutAdmissions").mockImplementation((async (input, context) => {
      if (!Array.isArray(input) && "payment_session_id" in input && input.payment_session_id) throw new Error("Binding interrupted")
      return update(input, context)
    }) as typeof admissions.updateCheckoutAdmissions)
    let id: string
    try {
      const quote_revision = await refreshQuote(cart.id, customer.token)
      expect((await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)).status).toBe(500)
      const attempt = (await admissions.activeForCart(cart.id))!
      id = attempt.id
      const payment = await fetch(app.baseUrl + new URL(attempt.gateway_link!).pathname, { method: "POST", redirect: "manual" })
      await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })
      for (let failure = 0; failure < failures; failure++) {
        const current = await admissions.retrieveCheckoutAdmission(id)
        await expect(reconcileFixtureSep(app.container, id, new Date(Math.max(Date.now(), current.next_check_at!.getTime())))).rejects.toThrow("Binding interrupted")
      }
    } finally {
      fault.mockRestore()
    }
    const before = await admissions.retrieveCheckoutAdmission(id!)
    expect(before).toMatchObject({ status: "verified", gateway_retry_count: 2, local_retry_count: failures,
      local_recovery_held: failures === 5, gateway_disputed_at: null, payment_session_id: null, confirmation_call_id: expect.any(String) })
    expect(await admissions.retrieveSepGatewayCall(before.confirmation_call_id!)).toMatchObject({
      operation: "verify", completed_at: before.verified_at, observation: { trx: before.gateway_transaction_id, state: 100 },
    })
    expect(await ordersFor(cart.id)).toHaveLength(0)
    if (failures === 5) {
      expect(before.next_check_at).toBeNull()
      await reconcileFixtureSep(app.container, id!, new Date(Date.now() + 24 * 60 * 60_000))
      expect(await ordersFor(cart.id)).toHaveLength(0)
      expect(await admissions.listSepGatewayCalls({ attempt_id: id! })).toHaveLength(2)
      const result = await fetch(app.baseUrl + `/store/payment/results/${id!}`, { headers: {
        "x-publishable-api-key": publishableKey, authorization: `Bearer ${customer.token}`,
      } })
      expect(await result.json()).toMatchObject({ status: "review", tracking_id: before.store_tracking_code })
      return
    }
    await restartSepWorker(id!)
    const after = await admissions.retrieveCheckoutAdmission(id!)
    expect(after).toMatchObject({ status: "applied", gateway_retry_count: 2, local_retry_count: failures, follow_up_due_at: before.follow_up_due_at })
    const payment = await app.container.resolve(Modules.PAYMENT).retrievePayment(after.payment_id!, { relations: ["captures"] })
    expect(payment.captures).toHaveLength(1)
    expect(await ordersFor(cart.id)).toHaveLength(1)
    expect(await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })).toHaveLength(1)
  })


  it("preserves the attempt, retry schedule, and follow-up deadline across a fresh process", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const response = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)
    expect(response.status).toBe(200)
    const { result_id: id, payment_url: link } = await response.json()
    const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
    expect(payment.status).toBe(303)
    expect((await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })).status).toBe(302)
    await reconcileFixtureSep(app.container, id, new Date())
    const admissions = checkoutAdmissions(app.container)
    const before = await admissions.retrieveCheckoutAdmission(id)
    expect(before.status).toBe("applied")
    const due = before.follow_up_due_at!
    expect(due.getTime() - before.verified_at!.getTime()).toBe(24 * 60 * 60_000)
    const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-early-inquiry-${randomUUID()}@example.test` })
    const token = generateJwtToken(
      { actor_id: admin.id, actor_type: "user", auth_identity_id: "test-user" },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
    const previousOperators = process.env.SEP_EVIDENCE_OPERATOR_IDS
    process.env.SEP_EVIDENCE_OPERATOR_IDS = admin.id
    try {
      const path = `/admin/orders/${before.order_id}/sep-shipment`
      const response = await fetch(app.baseUrl + path, { headers: { authorization: `Bearer ${token}` } })
      expect(await response.json()).toMatchObject({
        eligible: false, reason: "follow_up_not_due", actions: { retry_inquiry: false },
      })
      expect((await post(path, { action: "retry_inquiry", reason: "Too early" }, token)).status).toBe(409)
      expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({
        operator_evidence: null, next_check_at: due, follow_up_due_at: due, follow_up_passed_at: null,
      })
    } finally {
      if (previousOperators === undefined) delete process.env.SEP_EVIDENCE_OPERATOR_IDS
      else process.env.SEP_EVIDENCE_OPERATOR_IDS = previousOperators
    }
    await restartSepWorker(id)
    expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({
      gateway_transaction_id: before.gateway_transaction_id, payment_session_id: before.payment_session_id,
      order_id: before.order_id, follow_up_due_at: due, follow_up_passed_at: due, next_check_at: null,
    })
    expect(await ordersFor(cart.id)).toHaveLength(1)
    expect(await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })).toHaveLength(1)
  })


  const storefrontBrowser = process.env.SEP_STOREFRONT_PLAYWRIGHT_MODULE
  const browserTest = storefrontBrowser ? it : it.skip
  browserTest("keeps pending, stale and foreign carts through the real Storefront and clears the matching confirmed cart", async () => {
    const owner = await customerFixture()
    const other = await customerFixture()
    const cart = await cartFixture(owner)
    const staleCart = await cartFixture(owner)
    const regions = app.container.resolve(Modules.REGION)
    const existingRegions = await regions.listRegions({}, { relations: ["countries"] })
    const assignedCodes = new Set(existingRegions.flatMap((region) => region.countries?.map(({ iso_2 }) => iso_2) ?? []))
    const country = (await regions.listCountries()).find(({ iso_2 }) => !assignedCodes.has(iso_2))
    if (!country) throw new Error("No unassigned country for the isolated checkout fixture")
    await regions.updateRegions(regionId, { countries: [country.iso_2] })
    await app.container.resolve(Modules.FULFILLMENT).updateServiceZones(serviceZoneId, {
      geo_zones: [
        { type: "country", country_code: "ir" },
        { type: "country", country_code: country.iso_2 },
      ],
    })
    await app.container.resolve(Modules.CUSTOMER).createCustomerAddresses({
      customer_id: owner.id, first_name: "Fixture", last_name: "Shopper", city: "Tehran",
      address_1: "1 Fixture Street", country_code: country.iso_2, postal_code: "1234567890",
      phone: "09120000000", is_default_shipping: true,
    })
    const quote_revision = await refreshQuote(cart.id, owner.token)
    const response = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, owner.token)
    expect(response.status).toBe(200)
    const { result_id: id, payment_url: link } = await response.json()
    const probe = createServer()
    await new Promise<void>((resolve, reject) => {
      probe.once("error", reject)
      probe.listen(0, "127.0.0.1", resolve)
    })
    const address = probe.address()
    if (!address || typeof address === "string") throw new Error("No Storefront fixture port")
    await new Promise<void>((resolve) => probe.close(() => resolve()))
    const origin = `http://127.0.0.1:${address.port}`
    const oldStorefrontOrigin = process.env.STOREFRONT_PUBLIC_ORIGIN
    process.env.STOREFRONT_PUBLIC_ORIGIN = origin
    const storefront = spawn("pnpm", ["--dir", "../storefront", "exec", "next", "dev", "-p", String(address.port), "-H", "127.0.0.1"], {
      detached: true, stdio: "ignore", env: {
        ...process.env, NODE_ENV: "development", MEDUSA_INTERNAL_URL: app.baseUrl,
        STRAPI_INTERNAL_URL: app.baseUrl, STRAPI_API_TOKEN: "", NEXT_PUBLIC_BASE_URL: origin,
        NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: publishableKey,
      },
    })
    try {
      for (let attempt = 0; ; attempt++) {
        if (storefront.exitCode !== null || attempt > 50) throw new Error("Fixture Storefront did not start")
        try {
          await fetch(`${origin}/payment-result`, { signal: AbortSignal.timeout(1500) })
          break
        } catch {
          await wait(250)
        }
      }
      const { chromium } = require(storefrontBrowser!)
      const browser = await chromium.launch({ channel: "chrome" })
      try {
        const context = await browser.newContext()
        await context.route("**/*", (route: { request(): { url(): string }; continue(): Promise<void>; abort(): Promise<void> }) =>
          new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
        const page = await context.newPage()
        const url = `${origin}/payment-result?result_id=${encodeURIComponent(id)}`
        const useCart = (token: string, cartId: string) => context.addCookies([
          { name: "_medusa_jwt", value: token, url: origin },
          { name: "_medusa_cart_id", value: cartId, url: origin },
        ])
        const activeCart = async () => (await context.cookies()).find((cookie: { name: string }) => cookie.name === "_medusa_cart_id")?.value
        const heading = (name: string) => page.getByRole("heading", { name }).waitFor()
        await useCart(owner.token, cart.id)
        await page.goto(url, { waitUntil: "domcontentloaded" })
        await heading("وضعیت پرداخت در حال بررسی است")
        expect(await activeCart()).toBe(cart.id)
        await page.getByText("هنوز دریافت نشده", { exact: true }).waitFor()
        const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
        expect(payment.status).toBe(303)
        const forwarded = await fetch(origin + "/api/commerce" + payment.headers.get("location"), { redirect: "manual" })
        expect(forwarded.status).toBe(302)
        expect(forwarded.headers.get("location")).toBe(`${origin}/payment-result?result_id=${encodeURIComponent(id)}`)
        const attempts = checkoutAdmissions(app.container)
        const syntheticBankCode = `000${randomUUID().replace(/-/g, "")}`
        const tracked = await attempts.retrieveCheckoutAdmission(id)
        await attempts.updateSepGatewayFixtures({ id: tracked.gateway_transaction_id!, bank_tracking_code: syntheticBankCode })
        await useCart(owner.token, staleCart.id)
        await reconcileFixtureSep(app.container, id, new Date())

        await page.reload({ waitUntil: "domcontentloaded" })
        await heading("پرداخت با موفقیت انجام شد")
        expect(await activeCart()).toBe(staleCart.id)
        const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-tracking-${randomUUID()}@example.test` })
        const adminToken = generateJwtToken({ actor_id: admin.id, actor_type: "user", auth_identity_id: "fixture" },
          { secret: "sep-test-jwt", expiresIn: "10m" })
        for (const [expected, kind] of [[tracked.store_tracking_code!, "store_tracking_code"], [syntheticBankCode, "bank_tracking_code"]]) {
          const code = await page.getByText(expected, { exact: true }).textContent()
          const search = await context.request.get(`${app.baseUrl}/admin/sep-attempts?q=${encodeURIComponent(code!)}`, {
            headers: { authorization: `Bearer ${adminToken}` },
          })
          expect(search.status()).toBe(200)
          expect(await search.json()).toMatchObject({ attempts: [{ attempt_id: id, matched_identifiers: [kind] }] })
        }
        const detail = await context.request.get(`${app.baseUrl}/admin/sep-attempts/${id}`, {
          headers: { authorization: `Bearer ${adminToken}` },
        })
        expect(await detail.json()).toMatchObject({ expected: { trx: tracked.gateway_transaction_id, amount },
          confirmation: { value: { operation: "verify", terminal: null, comparison: "match", bank_tracking_code: syntheticBankCode } },
          latest_inquiry: { value: { operation: "inquire" } },
        })
        await useCart(other.token, staleCart.id)
        await page.reload({ waitUntil: "domcontentloaded" })
        await heading("وضعیت پرداخت مشخص نیست")
        expect(await activeCart()).toBe(staleCart.id)
        await useCart(owner.token, cart.id)
        await page.reload({ waitUntil: "domcontentloaded" })
        await heading("پرداخت با موفقیت انجام شد")
        for (let i = 0; await activeCart() && i < 100; i++) await wait(50)
        expect(await activeCart()).toBeUndefined()
        await page.reload({ waitUntil: "domcontentloaded" })
        await heading("پرداخت با موفقیت انجام شد")
        expect(await ordersFor(cart.id)).toHaveLength(1)
        expect(await owner.storeCredit.listAccountTransactions({ account_id: owner.wallet.id })).toHaveLength(1)

        await useCart(owner.token, staleCart.id)
        await page.setViewportSize({ width: 390, height: 844 })
        await page.goto(`${origin}/account/checkout`, { waitUntil: "domcontentloaded" })
        const addressSaved = page.waitForResponse((response: { url(): string; request(): { method(): string } }) =>
          response.url().endsWith(`/store/carts/${staleCart.id}`) && response.request().method() === "POST")
        await page.getByRole("button", { name: "ادامه به بازبینی سفارش" }).click()
        expect((await addressSaved).status()).toBe(200)
        const sep = page.getByRole("button", { name: /پرداخت با درگاه/ })
        const pay = page.getByRole("button", { name: "پرداخت و ثبت سفارش" })
        await sep.waitFor()
        // Wait for refreshReviewQuote to establish quoteRevision before asserting default selection.
        await page.waitForFunction(
          () => {
            const btn = Array.from(document.querySelectorAll("button")).find((el) =>
              el.textContent?.includes("پرداخت و ثبت سفارش"),
            ) as HTMLButtonElement | undefined
            return Boolean(btn && !btn.disabled)
          },
          undefined,
          { timeout: 15_000 },
        )
        expect(await pay.isDisabled()).toBe(false)
        expect(await sep.isDisabled()).toBe(false)
        expect(await sep.getAttribute("aria-pressed")).toBe("true")
        await page.setViewportSize({ width: 1280, height: 900 })
        expect(await sep.getAttribute("aria-pressed")).toBe("true")
        const wallet = page.getByRole("button", { name: /پرداخت با کیف پول/ })
        await wallet.click()
        expect(await wallet.getAttribute("aria-pressed")).toBe("true")
        await sep.click()
        expect(await sep.getAttribute("aria-pressed")).toBe("true")
        // The address refresh removes the manual shipping fixture. Restore
        // an already selected shipping method before exercising payment.
        const prepared = await loadSepCart(app.container, staleCart.id)
        if (!prepared?.shipping_methods.length) await app.container.resolve(Modules.CART)
          .addShippingMethods(staleCart.id, [{ name: "Fixture shipping", shipping_option_id: freeShippingOptionId, amount: 0 }])
        await page.getByRole("button", { name: "پرداخت و ثبت سفارش" }).click()
        const admissions = checkoutAdmissions(app.container)
        for (let i = 0; i < 100; i++) {
          const attempt = await admissions.activeForCart(staleCart.id)
          if (attempt?.payment_session_id) break
          await wait(50)
        }
        const attempt = await admissions.activeForCart(staleCart.id)
        if (!attempt) throw new Error(`Storefront did not initiate SEP: ${(await page.locator("main").innerText()).slice(-800)}`)
        expect(attempt).toMatchObject({
          method: "sep", status: "reserved", gateway_transaction_id: expect.any(String), payment_session_id: expect.any(String),
        })
        expect(await ordersFor(staleCart.id)).toHaveLength(0)
      } finally {
        await browser.close()
      }
    } finally {
      if (oldStorefrontOrigin === undefined) delete process.env.STOREFRONT_PUBLIC_ORIGIN
      else process.env.STOREFRONT_PUBLIC_ORIGIN = oldStorefrontOrigin
      if (storefront.pid && storefront.exitCode === null) process.kill(-storefront.pid, "SIGTERM")
    }
  }, 120_000)

  it.each([29, 30])("processes the fixture callback at %i minutes after payment", async (minutes) => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer, minutes === 29 ? 3 : 1)
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const response = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)
    expect(response.status).toBe(200)
    const { result_id: id, payment_url: link } = await response.json()
    const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
    expect(payment.status).toBe(303)
    const callback = app.baseUrl + payment.headers.get("location")
    const callbacks = await Promise.all(Array.from({ length: 3 }, () => fetch(callback, { redirect: "manual" })))
    expect(callbacks.map(({ status }) => status)).toEqual([302, 302, 302])
    expect(new URL(callbacks[0].headers.get("location")!).searchParams.get("result_id")).toBe(id)
    expect(await ordersFor(cart.id)).toHaveLength(0)
    const admissions = checkoutAdmissions(app.container)
    const [fixture] = await admissions.listSepGatewayFixtures({ attempt_id: id })
    // Backdate only the fixture clock. The production-shaped gateway and
    // callback routes above still create and pay the transaction.
    const paidAt = new Date(Date.now() - 25 * 60 * 60_000)
    await admissions.updateSepGatewayFixtures({ id: fixture.id, paid_at: paidAt })
    const now = new Date(paidAt.getTime() + minutes * 60_000)
    await admissions.updateCheckoutAdmissions({ id, next_check_at: now })
    await Promise.all([reconcileFixtureSep(app.container, id, now), reconcileFixtureSep(app.container, id, now)])
    const attempt = await admissions.retrieveCheckoutAdmission(id)
    expect(attempt.status).toBe(minutes === 29 ? "applied" : "review")
    expect(await ordersFor(cart.id)).toHaveLength(minutes === 29 ? 1 : 0)
    if (minutes === 29) {
      expect(attempt.gateway_terminal_code).toBeNull()
      const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-shipment-${randomUUID()}@example.test` })
      const token = generateJwtToken(
        { actor_id: admin.id, actor_type: "user", auth_identity_id: "test-user" },
        { secret: "sep-test-jwt", expiresIn: "10m" },
      )
      const orders = app.container.resolve(Modules.ORDER)
      const order = await orders.retrieveOrder(attempt.order_id!, { relations: ["items"] })
      const orderId = order.id
      const itemId = order.items![0].id
      const items = [{ id: itemId, quantity: 1 }]
      const fulfillment = app.container.resolve(Modules.FULFILLMENT)
      const profile = await fulfillment.createShippingProfiles({ name: `SEP ${randomUUID()}`, type: "default" })
      const set = await fulfillment.createFulfillmentSets({ name: `SEP ${randomUUID()}`, type: "shipping" })
      const zone = await fulfillment.createServiceZones({
        name: `Fixture zone ${randomUUID()}`, fulfillment_set_id: set.id, geo_zones: [{ type: "country", country_code: "ir" }],
      })
      const location = await app.container.resolve(Modules.STOCK_LOCATION).createStockLocations({ name: `SEP fixture warehouse ${randomUUID()}` })
      const option = await fulfillment.createShippingOptions({
        name: "Fixture fulfillment", price_type: "flat", service_zone_id: zone.id, shipping_profile_id: profile.id,
        provider_id: "manual_manual", type: { label: "Fixture", description: "Fixture", code: "fixture" },
      })
      const create = { items, location_id: location.id, shipping_option_id: option.id }
      const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
      const fulfillmentLinks = async () => (await query.graph({
        entity: "order_fulfillment", filters: { order_id: orderId }, fields: ["fulfillment_id"],
      })).data
      const nativeCreate = jest.spyOn(fulfillment, "createFulfillment")
      const nativeUpdate = jest.spyOn(fulfillment, "updateFulfillment")
      const provider = (fulfillment as unknown as { fulfillmentProviderService_: {
        createFulfillment: (...args: unknown[]) => Promise<unknown>
      } }).fulfillmentProviderService_
      const createCarrierFulfillment = provider.createFulfillment.bind(provider)
      const carrierCreate = jest.spyOn(provider, "createFulfillment")
      const registerShipment = jest.spyOn(orders, "registerShipment")
      const inventory = app.container.resolve(Modules.INVENTORY)
      const updateReservations = jest.spyOn(inventory, "updateReservationItems")
      const deleteReservations = jest.spyOn(inventory, "deleteReservationItems")
      const previousOperators = process.env.SEP_EVIDENCE_OPERATOR_IDS
      try {
        const readinessPath = `/admin/orders/${orderId}/sep-shipment`
        const readReadiness = async () => {
          const response = await fetch(app.baseUrl + readinessPath, { headers: { authorization: `Bearer ${token}` } })
          expect(response.status).toBe(200)
          return response.json()
        }
        const worklist = async () => {
          const response = await fetch(app.baseUrl + "/admin/sep-shipment-worklist", { headers: { authorization: `Bearer ${token}` } })
          expect(response.status).toBe(200)
          return response.json()
        }
        const annotation = { action: "annotate_terminal", terminal_code: "4321", reason: "Merchant support supplied missing metadata." }
        expect((await fetch(app.baseUrl + readinessPath)).status).toBe(401)
        expect((await post(readinessPath, annotation, customer.token)).status).toBe(401)
        process.env.SEP_EVIDENCE_OPERATOR_IDS = ""
        expect((await post(readinessPath, annotation, token)).status).toBe(403)
        expect(await readReadiness()).toMatchObject({ eligible: false, attempt_id: id, operator_evidence: null })
        process.env.SEP_EVIDENCE_OPERATOR_IDS = admin.id
        expect(await readReadiness()).toMatchObject({
          eligible: false, reason: "inquiry_pending", follow_up_due_at: attempt.follow_up_due_at!.toISOString(),
          latest_inquiry: null, attempt_id: id, actions: { annotate_terminal: true },
        })
        expect((await post(readinessPath, { ...annotation, terminal_code: "secret-text" }, token)).status).toBe(400)
        const annotations = await Promise.all([post(readinessPath, annotation, token), post(readinessPath, annotation, token)])
        expect(annotations.map(({ status }) => status)).toEqual([204, 204])
        expect((await post(readinessPath, { ...annotation, terminal_code: "4322" }, token)).status).toBe(409)
        expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({
          gateway_terminal_code: null, gateway_evidence: attempt.gateway_evidence,
          verified_at: attempt.verified_at, verified_amount: attempt.verified_amount, follow_up_due_at: attempt.follow_up_due_at,
          gateway_transaction_id: attempt.gateway_transaction_id,
        })
        expect(await readReadiness()).toMatchObject({
          eligible: false, operator_evidence: { terminal_annotation: {
            actor_id: admin.id, at: expect.any(String), reason: annotation.reason, terminal_code: "4321",
          } },
        })

        for (const workflowId of [
          createOrderFulfillmentWorkflowId, createFulfillmentWorkflowId, createOrderShipmentWorkflowId,
          createShipmentWorkflowId, updateFulfillmentWorkflowId,
        ]) {
          const response = await post(`/admin/workflows-executions/${workflowId}/run`, { input: { ...create, order_id: orderId } }, token)
          expect({ workflowId, status: response.status, body: await response.json() }).toMatchObject({
            workflowId, status: 400, body: { type: "not_allowed" },
          })
        }
        const denied = await post(`/admin/orders/${orderId}/fulfillments`, create, token)
        expect(denied.status).toBe(400)
        expect(await denied.json()).toMatchObject({ type: "not_allowed" })
        const standalone = await post("/admin/fulfillments", {
          order_id: orderId, location_id: location.id, provider_id: "manual_manual",
          delivery_address: { address_1: "Fixture", country_code: "ir" },
          items: [{ line_item_id: itemId, quantity: 1, title: "Fixture", sku: "", barcode: "" }],
          labels: [], data: null, metadata: null,
        }, token)
        expect(standalone.status).toBe(400)
        expect(await standalone.json()).toMatchObject({ type: "not_allowed" })
        const guarded = await dispatchOrderFulfillmentWorkflow(app.container).run({
          input: { ...create, order_id: orderId }, throwOnError: false,
        })
        expect(guarded.errors).toHaveLength(1)
        expect(await fulfillmentLinks()).toHaveLength(0)
        expect(nativeCreate).not.toHaveBeenCalled()
        expect(nativeUpdate).not.toHaveBeenCalled()
        expect(carrierCreate).not.toHaveBeenCalled()
        expect(registerShipment).not.toHaveBeenCalled()
        expect(updateReservations).not.toHaveBeenCalled()
        expect(deleteReservations).not.toHaveBeenCalled()

        const due = attempt.follow_up_due_at!
        await runSepReconciliation(app.container, new Date(due.getTime() - 1))
        expect((await admissions.retrieveCheckoutAdmission(id)).follow_up_passed_at).toBeNull()
        expect((await post(`/admin/orders/${orderId}/fulfillments`, create, token)).status).toBe(400)
        expect(nativeCreate).not.toHaveBeenCalled()
        expect((await worklist()).order_ids).not.toContain(orderId)
        const inquiry = jest.spyOn(admissions, "listSepGatewayFixtures")
        try {
          await reconcileFixtureSep(app.container, id, due)
          expect(inquiry.mock.calls.filter(([filter]) => filter?.id === fixture.id)).toHaveLength(1)
          expect(inquiry.mock.calls.filter(([filter]) => filter?.id === fixture.id)).toHaveLength(1)
        } finally {
          inquiry.mockRestore()
        }
        const eligible = await readReadiness()
        expect(eligible).toMatchObject({
          eligible: true, reason: null, follow_up_due_at: due.toISOString(),
          latest_inquiry: { state: 100, http_status: 200 },
        })
        expect(JSON.stringify(eligible)).not.toContain(fixture.id)
        expect((await orders.retrieveOrder(orderId)).status).toBe(order.status)
        // Use the current attempt as the cursor boundary to exclude historical
        // fixture runs in this persistent integration database.
        const previousAttempt = (await admissions.listCheckoutAdmissions({
          id: { $lt: id }, method: "sep", status: "applied", follow_up_passed_at: { $ne: null },
        }, { take: 1, order: { id: "DESC" } }))[0]
        const pageForOrder = async () => {
          const response = await fetch(app.baseUrl + `/admin/sep-shipment-worklist?limit=1${previousAttempt ? `&cursor=${previousAttempt.id}` : ""}`, {
            headers: { authorization: `Bearer ${token}` },
          })
          expect(response.status).toBe(200)
          return response.json()
        }
        expect((await pageForOrder()).order_ids).toContain(orderId)

        await orders.createOrderLineItemAdjustments({ item_id: itemId, amount: 1000, code: "SEP-TEST-EDIT" })
        try {
          expect(await readReadiness()).toMatchObject({ eligible: false, reason: "review" })
          expect((await post(`/admin/orders/${orderId}/fulfillments`, create, token)).status).toBe(400)
          expect(nativeCreate).not.toHaveBeenCalled()
        } finally {
          await orders.setOrderLineItemAdjustments(orderId, [])
        }

        const oversized = { ...create, items: [{ id: itemId, quantity: 4 }] }
        expect((await post(`/admin/orders/${orderId}/fulfillments`, oversized, token)).status).toBe(400)
        const rejectedQuantity = await dispatchOrderFulfillmentWorkflow(app.container).run({
          input: { ...oversized, order_id: orderId }, throwOnError: false,
        })
        expect(rejectedQuantity.errors).toHaveLength(1)
        expect(nativeCreate).not.toHaveBeenCalled()
        expect(carrierCreate).not.toHaveBeenCalled()

        let reachedCarrier!: () => void
        let releaseCarrier!: () => void
        const enteredCarrier = new Promise<void>((resolve) => { reachedCarrier = resolve })
        const carrierGate = new Promise<void>((resolve) => { releaseCarrier = resolve })
        carrierCreate.mockImplementationOnce(async (...args) => {
          reachedCarrier()
          await carrierGate
          return createCarrierFulfillment(...args)
        })
        const makingFulfillment = post(`/admin/orders/${orderId}/fulfillments`, create, token)
        let cancellation: Promise<Response> | undefined
        const locking = app.container.resolve(Modules.LOCKING)
        const executeLock = locking.execute.bind(locking)
        let requestedLock!: () => void
        const lockRequested = new Promise<void>((resolve) => { requestedLock = resolve })
        const observeLock = jest.spyOn(locking, "execute")
        try {
          await Promise.race([enteredCarrier, makingFulfillment.then(() => { throw new Error("Fulfillment finished without reaching carrier") })])
          observeLock.mockImplementation((key, callback, options) => {
            if (key === `order-settlement:${orderId}`) requestedLock()
            return executeLock(key, callback, options)
          })
          cancellation = post(`/store/orders/${orderId}/cancel-to-wallet`, {}, customer.token)
          await Promise.race([lockRequested, cancellation.then(() => { throw new Error("Cancellation returned without requesting the order lock") })])
        } finally {
          observeLock.mockRestore()
          releaseCarrier()
        }
        const permitted = await makingFulfillment
        expect((await cancellation)?.status).toBe(400)
        const permittedBody = await permitted.json()
        expect({ status: permitted.status, body: permittedBody }).toMatchObject({ status: 200 })
        const [fulfillmentLink] = await fulfillmentLinks()
        const fulfillmentId = fulfillmentLink?.fulfillment_id
        expect(fulfillmentId).toBeDefined()
        expect(nativeCreate).toHaveBeenCalledTimes(1)
        expect(carrierCreate).toHaveBeenCalledTimes(1)
        const shipment = { items, labels: [] }
        const orderShipment = `/admin/orders/${orderId}/fulfillments/${fulfillmentId}/shipments`
        const genericShipment = `/admin/fulfillments/${fulfillmentId}/shipment`

        // Simulate a subsequent trusted discrepancy before shipment registration.
        await admissions.updateCheckoutAdmissions({ id, gateway_disputed_at: due })
        const before = await fulfillment.retrieveFulfillment(fulfillmentId!)
        expect((await post(orderShipment, shipment, token)).status).toBe(400)
        expect((await post(genericShipment, { labels: [] }, token)).status).toBe(400)
        const rejected = await dispatchOrderShipmentWorkflow(app.container).run({
          input: { ...shipment, order_id: orderId, fulfillment_id: fulfillmentId! }, throwOnError: false,
        })
        expect(rejected.errors).toHaveLength(1)
        expect(await fulfillment.retrieveFulfillment(fulfillmentId!)).toEqual(before)
        expect(nativeUpdate).not.toHaveBeenCalled()
        expect(registerShipment).not.toHaveBeenCalled()
        expect(carrierCreate).toHaveBeenCalledTimes(1)

        await admissions.updateCheckoutAdmissions({ id, gateway_disputed_at: null })
        const shipped = await post(orderShipment, shipment, token)
        expect({ status: shipped.status, body: await shipped.json() }).toMatchObject({ status: 200 })
        expect((await fulfillment.retrieveFulfillment(fulfillmentId!)).shipped_at).toBeTruthy()
        expect(await fulfillmentLinks()).toHaveLength(1)
        expect(await readReadiness()).toMatchObject({ eligible: true })
        expect((await pageForOrder()).order_ids).toContain(orderId)

        const { result: secondFulfillment } = await dispatchOrderFulfillmentWorkflow(app.container).run({
          input: { ...create, order_id: orderId },
        })
        await dispatchOrderShipmentWorkflow(app.container).run({
          input: { ...shipment, order_id: orderId, fulfillment_id: secondFulfillment.id },
        })
        expect((await fulfillment.retrieveFulfillment(secondFulfillment.id)).shipped_at).toBeTruthy()
        expect(await readReadiness()).toMatchObject({ eligible: true })

        const { result: finalFulfillment } = await dispatchOrderFulfillmentWorkflow(app.container).run({
          input: { ...create, order_id: orderId },
        })
        const generic = await post(`/admin/fulfillments/${finalFulfillment.id}/shipment`, { labels: [] }, token)
        expect({ status: generic.status, body: await generic.json() }).toMatchObject({ status: 200 })
        expect((await fulfillment.retrieveFulfillment(finalFulfillment.id)).shipped_at).toBeTruthy()
        expect(await fulfillmentLinks()).toHaveLength(3)
        const orderAfterShipment = await orders.retrieveOrder(orderId, { relations: ["items"] })
        expect(Number(orderAfterShipment.items![0].detail?.shipped_quantity)).toBe(3)
        expect(await readReadiness()).toMatchObject({ eligible: false, reason: "no_dispatchable_items" })
        expect((await pageForOrder()).order_ids).not.toContain(orderId)

        const replay = await fetch(callback, { redirect: "manual" })
        expect(replay.status).toBe(302)
        expect((await admissions.retrieveCheckoutAdmission(id)).follow_up_due_at).toEqual(due)
      } finally {
        if (previousOperators === undefined) delete process.env.SEP_EVIDENCE_OPERATOR_IDS
        else process.env.SEP_EVIDENCE_OPERATOR_IDS = previousOperators
        nativeCreate.mockRestore()
        nativeUpdate.mockRestore()
        carrierCreate.mockRestore()
        registerShipment.mockRestore()
        updateReservations.mockRestore()
        deleteReservations.mockRestore()
      }
    }
    expect(await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })).toHaveLength(1)
  })


  it.each(["matching", "discrepancy"] as const)("processes a %s inquiry after cancellation for financial review only", async (scenario) => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const start = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)
    const { result_id: id, payment_url: link } = await start.json()
    const paid = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
    await fetch(app.baseUrl + paid.headers.get("location"), { redirect: "manual" })
    await reconcileFixtureSep(app.container, id, new Date())
    const admissions = checkoutAdmissions(app.container)
    const before = await admissions.retrieveCheckoutAdmission(id)
    expect(before.status).toBe("applied")
    const canceled = await post(`/store/orders/${before.order_id}/cancel-to-wallet`, {}, customer.token)
    expect(canceled.status).toBe(200)
    const ledger = () => customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })
    const originalLedger = await ledger()
    const credit = originalLedger.find((tx) => tx.reference === "order_cancellation")
    expect(credit).toBeDefined()
    const balance = await customer.storeCredit.retrieveAccountStats({ account_id: customer.wallet.id })
    if (scenario === "discrepancy") {
      await admissions.updateSepGatewayFixtures({ id: before.gateway_transaction_id!, amount: amount + 1 })
    }
    await reconcileFixtureSep(app.container, id, before.follow_up_due_at!)
    const after = await admissions.retrieveCheckoutAdmission(id)
    expect(after).toMatchObject({ status: "applied", follow_up_passed_at: null, next_check_at: null })
    expect(after.gateway_evidence).toMatchObject({ outcome: scenario })
    if (scenario === "discrepancy") {
      expect(after.follow_up_control).toMatchObject({ financial_review: {
        call_id: after.gateway_evidence!.call_id, cancellation_id: expect.any(String),
        cancellation_credit_transaction_id: credit!.id, order_id: before.order_id,
      } })
    }
    expect(await ledger()).toEqual(originalLedger)
    expect(await customer.storeCredit.retrieveAccountStats({ account_id: customer.wallet.id })).toEqual(balance)
    expect(await app.container.resolve(Modules.ORDER).retrieveOrder(before.order_id!)).toMatchObject({ status: "canceled" })
  })

  it.each(["timeout", "authentication", "invalid_response", "unknown", "abandoned", "abandoned_then_match", "matching", "write_failure"] as const)(
    "evaluates manual approval when the final follow-up result is %s", async (finalResult) => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const { result_id: id, payment_url: link } = await (await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)).json()
    const paid = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
    await fetch(app.baseUrl + paid.headers.get("location"), { redirect: "manual" })
    const admissions = checkoutAdmissions(app.container)
    const [fixture] = await admissions.listSepGatewayFixtures({ attempt_id: id })
    const backdated = new Date(Date.now() - 25 * 60 * 60_000)
    await admissions.updateSepGatewayFixtures({ id: fixture.id, paid_at: backdated })
    await admissions.updateCheckoutAdmissions({ id, next_check_at: backdated })
    await reconcileFixtureSep(app.container, id, backdated)
    const before = await admissions.retrieveCheckoutAdmission(id)
    const due = before.follow_up_due_at!
    const path = `/admin/orders/${before.order_id}/sep-shipment`
    const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-approval-${randomUUID()}@example.test` })
    const token = generateJwtToken({ actor_id: admin.id, actor_type: "user", auth_identity_id: "fixture" },
      { secret: "sep-test-jwt", expiresIn: "10m" })
    const readiness = async () => (await fetch(app.baseUrl + path, { headers: { authorization: `Bearer ${token}` } })).json()
    const approval = {
      action: "approve_shipment", reason: "Matched the merchant record after repeated timeouts",
      evidence_reference: "fixture-report-001", trx: fixture.id, amount, terminal_code: null,
    }
    const previousOperators = process.env.SEP_EVIDENCE_OPERATOR_IDS
    process.env.SEP_EVIDENCE_OPERATOR_IDS = admin.id
    const inquiry = jest.spyOn(admissions, "listSepGatewayFixtures").mockRejectedValue(new SepGatewayError("unknown", undefined, "timeout"))
    try {
      for (const [index, offset] of [0, 30_000, 120_000].entries()) {
        if (index === 1 && finalResult === "abandoned_then_match") break
        if (index === 2 && finalResult !== "timeout") break
        const at = new Date(due.getTime() + offset)
        await reconcileFixtureSep(app.container, id, new Date(at.getTime() - 1))
        expect(inquiry).toHaveBeenCalledTimes(index)
        await Promise.all([reconcileFixtureSep(app.container, id, at), reconcileFixtureSep(app.container, id, at)])
        expect(inquiry).toHaveBeenCalledTimes(index + 1)
        if (index < 2) expect((await post(path, approval, token)).status).toBe(409)
      }
      if (finalResult !== "timeout") {
        const at = new Date(due.getTime() + (finalResult === "abandoned_then_match" ? 30_000 : 120_000))
        if (finalResult === "abandoned" || finalResult === "abandoned_then_match") {
          let deliver!: (value: [typeof fixture]) => void
          let began!: () => void
          const beganCall = new Promise<void>((resolve) => { began = resolve })
          inquiry.mockImplementationOnce(async () => {
            began()
            return new Promise((resolve) => { deliver = resolve })
          })
          const stale = reconcileFixtureSep(app.container, id, at)
          await beganCall
          const active = await admissions.retrieveCheckoutAdmission(id)
          expect(await readiness()).toMatchObject({ eligible: false, reason: "inquiry_pending" })
          await reconcileFixtureSep(app.container, id, active.next_check_at!)
          deliver([{ ...fixture, verified_at: at }])
          await stale
          if (finalResult === "abandoned_then_match") {
            expect(await readiness()).toMatchObject({ eligible: false })
            const finalSlot = new Date(due.getTime() + 120_000)
            inquiry.mockResolvedValueOnce([{ ...fixture, verified_at: finalSlot }])
            await reconcileFixtureSep(app.container, id, finalSlot)
            expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({ follow_up_passed_at: finalSlot })
          }
        } else if (finalResult === "write_failure") {
          inquiry.mockResolvedValueOnce([{ ...fixture, verified_at: at, amount: amount + 1 }])
          const finish = jest.spyOn(admissions, "updateCheckoutAdmissions").mockRejectedValueOnce(new Error("Start checkpoint failed"))
          await expect(reconcileFixtureSep(app.container, id, at)).rejects.toThrow("Start checkpoint failed")
          finish.mockRestore()
          expect(inquiry).toHaveBeenCalledTimes(2)
          const attempt = await admissions.retrieveCheckoutAdmission(id)
          expect(attempt.next_check_at).toEqual(at)
          const update = admissions.updateCheckoutAdmissions.bind(admissions)
          const outcomeFault = jest.spyOn(admissions, "updateCheckoutAdmissions").mockImplementation((async (input, context) => {
            if (!Array.isArray(input) && "gateway_disputed_at" in input && input.gateway_disputed_at) throw new Error("Outcome persistence failed")
            return update(input, context)
          }) as typeof admissions.updateCheckoutAdmissions)
          try {
            await expect(reconcileFixtureSep(app.container, id, at)).rejects.toThrow("Outcome persistence failed")
          } finally {
            outcomeFault.mockRestore()
          }
          const [uncommitted] = await admissions.listSepGatewayCalls({ attempt_id: id, requested_at: at })
          expect(uncommitted).toMatchObject({ observation: null, completed_at: null })
          const attemptAfter = await admissions.retrieveCheckoutAdmission(id)
          expect(attemptAfter.gateway_disputed_at).toBeNull()
          expect(await readiness()).toMatchObject({ eligible: false, reason: "inquiry_pending" })
          await reconcileFixtureSep(app.container, id, attemptAfter.next_check_at!)
        } else {
          if (finalResult === "matching") inquiry.mockResolvedValueOnce([{ ...fixture, verified_at: at }])
          else inquiry.mockRejectedValueOnce(new SepGatewayError("unknown", undefined, finalResult))
          await reconcileFixtureSep(app.container, id, at)
        }
        const [recorded] = await admissions.listSepGatewayCalls({ attempt_id: id, requested_at: at })
        expect(recorded).toMatchObject({ observation: { outcome: finalResult === "write_failure" || finalResult === "abandoned_then_match" ? "abandoned" : finalResult } })
        expect((await post(path, approval, token)).status).toBe(409)
        expect(await readiness()).toMatchObject({ eligible: finalResult === "matching" || finalResult === "abandoned_then_match", actions: { approve_shipment: false } })
        return
      }
      const exhausted = await admissions.retrieveCheckoutAdmission(id)
      expect(exhausted).toMatchObject({ gateway_retry_count: before.gateway_retry_count, gateway_disputed_at: null, next_check_at: null })
      const calls = await admissions.listSepGatewayCalls({ attempt_id: id, requested_at: { $gte: due } }, { order: { requested_at: "ASC" } })
      expect(calls.map((call) => [call.requested_at.getTime() - due.getTime(), call.observation?.outcome]))
        .toEqual([[0, "timeout"], [30_000, "timeout"], [120_000, "timeout"]])
      expect((await post(path, { ...approval, amount: amount + 1 }, token)).status).toBe(409)
      expect((await post(path, approval, token)).status).toBe(204)
      expect(await readiness()).toMatchObject({ eligible: true, basis: "manual_approval",
        manual_shipment_approval: { actor_id: admin.id, inquiry_call_ids: calls.map((call) => call.id) },
      })
      const previousAttempt = (await admissions.listCheckoutAdmissions({
        id: { $lt: id }, method: "sep", status: "applied", order_id: { $ne: null },
        $or: [{ follow_up_passed_at: { $ne: null } }, { manual_shipment_approved_at: { $ne: null } }],
      }, { take: 1, order: { id: "DESC" } }))[0]
      const worklist = async () => (await fetch(app.baseUrl + `/admin/sep-shipment-worklist?limit=1${previousAttempt ? `&cursor=${previousAttempt.id}` : ""}`, {
        headers: { authorization: `Bearer ${token}` },
      })).json()
      expect((await worklist()).order_ids).toContain(before.order_id)
      expect((await post(path, { action: "retry_inquiry", reason: "Record one additional timeout" }, token)).status).toBe(204)
      const pendingInquiry = await admissions.retrieveCheckoutAdmission(id)
      await reconcileFixtureSep(app.container, id, pendingInquiry.next_check_at!)
      expect(await readiness()).toMatchObject({ eligible: true, basis: "manual_approval" })
      expect((await post(path, { action: "retry_inquiry", reason: "Check again" }, token)).status).toBe(204)
      const queued = await admissions.retrieveCheckoutAdmission(id)
      inquiry.mockRestore()
      await admissions.updateSepGatewayFixtures({ id: fixture.id, amount: amount + 1 })
      await reconcileFixtureSep(app.container, id, queued.next_check_at!)
      expect(await readiness()).toMatchObject({ eligible: false, reason: "review", financial_review: { order_id: before.order_id } })
      expect((await worklist()).order_ids).not.toContain(before.order_id)
    } finally {
      inquiry.mockRestore()
      if (previousOperators === undefined) delete process.env.SEP_EVIDENCE_OPERATOR_IDS
      else process.env.SEP_EVIDENCE_OPERATOR_IDS = previousOperators
    }
  })

  it("spaces recovery from actual starts when two overdue orders share a worker queue", async () => {
    const customer = await customerFixture()
    const admissions = checkoutAdmissions(app.container)
    const overdue: Awaited<ReturnType<typeof admissions.retrieveCheckoutAdmission>>[] = []
    const backdated = Date.now() - 25 * 60 * 60_000
    for (const delay of [0, 1000]) {
      const cart = await cartFixture(customer)
      const quote_revision = await refreshQuote(cart.id, customer.token)
      const { result_id: id, payment_url: link } = await (await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)).json()
      const paid = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
      await fetch(app.baseUrl + paid.headers.get("location"), { redirect: "manual" })
      const [gateway] = await admissions.listSepGatewayFixtures({ attempt_id: id })
      const at = new Date(backdated + delay)
      await admissions.updateSepGatewayFixtures({ id: gateway.id, paid_at: at })
      await admissions.updateCheckoutAdmissions({ id, next_check_at: at })
      await reconcileFixtureSep(app.container, id, at)
      overdue.push(await admissions.retrieveCheckoutAdmission(id))
    }
    const list = admissions.listCheckoutAdmissions.bind(admissions)
    const queue = jest.spyOn(admissions, "listCheckoutAdmissions").mockImplementation((async (filter, options, context) =>
      list(filter?.next_check_at && Array.isArray(filter.status)
        ? { ...filter, id: overdue.map((attempt) => attempt.id) } : filter, options, context)
    ) as typeof admissions.listCheckoutAdmissions)
    const bank = admissions.listSepGatewayFixtures.bind(admissions)
    const inquiry = jest.spyOn(admissions, "listSepGatewayFixtures").mockImplementation(async (filter, options, context) => {
      if (filter?.id === overdue[0].gateway_transaction_id) await wait(100)
      if (overdue.some((attempt) => filter?.id === attempt.gateway_transaction_id)) throw new SepGatewayError("unknown", undefined, "timeout")
      return bank(filter, options, context)
    })
    try {
      await runSepReconciliation(app.container)
      const calls = await Promise.all(overdue.map(async (attempt) => {
        const [call] = await admissions.listSepGatewayCalls({ attempt_id: attempt.id, requested_at: { $gte: attempt.follow_up_due_at! } })
        expect(call).toMatchObject({ observation: { outcome: "timeout" } })
        expect(await admissions.retrieveCheckoutAdmission(attempt.id)).toMatchObject({
          next_check_at: new Date(call.requested_at.getTime() + 30_000),
        })
        return call
      }))
      expect(calls[1].requested_at.getTime() - calls[0].requested_at.getTime()).toBeGreaterThanOrEqual(100)
      await runSepReconciliation(app.container)
      expect(inquiry).toHaveBeenCalledTimes(2)
    } finally {
      inquiry.mockRestore()
      queue.mockRestore()
    }
  })

  it("keeps dispatch on hold after a failed due inquiry and preserves the retry backoff", async () => {
    const owner = await customerFixture()
    const cart = await cartFixture(owner)
    const quote_revision = await refreshQuote(cart.id, owner.token)
    const start = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, owner.token)
    expect(start.status).toBe(200)
    const { result_id: id, payment_url: link } = await start.json()
    const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
    expect(payment.status).toBe(303)
    expect((await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })).status).toBe(302)
    const admissions = checkoutAdmissions(app.container)
    const [fixture] = await admissions.listSepGatewayFixtures({ attempt_id: id })
    const paidAt = new Date(Date.now() - 25 * 60 * 60_000)
    await admissions.updateSepGatewayFixtures({ id: fixture.id, paid_at: paidAt })
    await admissions.updateCheckoutAdmissions({ id, next_check_at: paidAt })
    await reconcileFixtureSep(app.container, id, paidAt)
    const attempt = await admissions.retrieveCheckoutAdmission(id)
    expect(attempt.status).toBe("applied")

    const orderId = attempt.order_id!
    const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-inquiry-fault-${randomUUID()}@example.test` })
    const token = generateJwtToken(
      { actor_id: admin.id, actor_type: "user", auth_identity_id: "test-user" },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
    const previousOperators = process.env.SEP_EVIDENCE_OPERATOR_IDS
    process.env.SEP_EVIDENCE_OPERATOR_IDS = admin.id
    const inquiry = jest.spyOn(admissions, "listSepGatewayFixtures").mockRejectedValueOnce(new SepGatewayError("unknown", undefined, "timeout"))
    const dispatch = jest.spyOn(app.container.resolve(Modules.FULFILLMENT), "createFulfillment")
    try {
      const path = `/admin/orders/${orderId}/sep-shipment`
      const retry = { action: "retry_inquiry", reason: "Investigate missing follow-up." }
      await reconcileFixtureSep(app.container, id, attempt.follow_up_due_at!)
      expect((await post(path, retry, token)).status).toBe(409)
      expect(inquiry).toHaveBeenCalledTimes(1)
      const state = await fetch(app.baseUrl + path, { headers: { authorization: `Bearer ${token}` } })
      expect(await state.json()).toMatchObject({
        eligible: false, reason: "inquiry_pending", latest_inquiry: { outcome: "timeout" },
        actions: { retry_inquiry: false },
      })
      expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({
        follow_up_due_at: attempt.follow_up_due_at, follow_up_passed_at: null, gateway_retry_count: attempt.gateway_retry_count,
        next_check_at: new Date(attempt.follow_up_due_at!.getTime() + 30_000),
      })
      const order = await app.container.resolve(Modules.ORDER).retrieveOrder(orderId, { relations: ["items"] })
      expect((await post(`/admin/orders/${orderId}/fulfillments`, { items: [{ id: order.items![0].id, quantity: 1 }] }, token)).status).toBe(400)
      expect(dispatch).not.toHaveBeenCalled()
      expect((await app.container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "order_fulfillment", fields: ["fulfillment_id"], filters: { order_id: orderId },
      })).data).toHaveLength(0)
    } finally {
      if (previousOperators === undefined) delete process.env.SEP_EVIDENCE_OPERATOR_IDS
      else process.env.SEP_EVIDENCE_OPERATOR_IDS = previousOperators
      inquiry.mockRestore()
      dispatch.mockRestore()
    }
  })

  it.each(["missing", "unverified", "mismatched"] as const)(
    "denies fulfillment after a %s due gateway inquiry without fulfillment effects", async (scenario) => {
      const customer = await customerFixture()
      const cart = await cartFixture(customer)
      const quote_revision = await refreshQuote(cart.id, customer.token)
      const start = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)
      expect(start.status).toBe(200)
      const { result_id: id, payment_url: link } = await start.json()
      const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
      expect(payment.status).toBe(303)
      expect((await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })).status).toBe(302)
      await reconcileFixtureSep(app.container, id, new Date())
      const admissions = checkoutAdmissions(app.container)
      const attempt = await admissions.retrieveCheckoutAdmission(id)
      expect(attempt.status).toBe("applied")
      const [transaction] = await admissions.listSepGatewayFixtures({ attempt_id: id })
      const evidence = scenario === "missing" ? [] :
        scenario === "unverified" ? [{ ...transaction, verified_at: null }] : [{ ...transaction, amount: amount + 1 }]
      const list = admissions.listSepGatewayFixtures.bind(admissions)
      const inquiry = jest.spyOn(admissions, "listSepGatewayFixtures").mockImplementation(async (filter, options) =>
        filter?.id === transaction.id
          ? evidence as Awaited<ReturnType<typeof admissions.listSepGatewayFixtures>>
          : list(filter, options),
      )
      const due = attempt.follow_up_due_at!
      try {
        await reconcileFixtureSep(app.container, id, due)
        expect(inquiry.mock.calls.filter(([filter]) => filter?.id === transaction.id)).toHaveLength(1)
      } finally {
        inquiry.mockRestore()
      }
      expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({
        follow_up_passed_at: null, gateway_disputed_at: due, next_check_at: null,
      })
      const orderId = attempt.order_id!
      const order = await app.container.resolve(Modules.ORDER).retrieveOrder(orderId, { relations: ["items"] })
      const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-inquiry-${randomUUID()}@example.test` })
      const token = generateJwtToken(
        { actor_id: admin.id, actor_type: "user", auth_identity_id: "test-user" },
        { secret: "sep-test-jwt", expiresIn: "10m" },
      )
      const fulfillment = app.container.resolve(Modules.FULFILLMENT)
      const dispatch = jest.spyOn(fulfillment, "createFulfillment")
      try {
        const denied = await post(`/admin/orders/${orderId}/fulfillments`, {
          items: [{ id: order.items![0].id, quantity: 1 }],
        }, token)
        expect(denied.status).toBe(400)
        expect(await denied.json()).toMatchObject({ type: "not_allowed" })
        expect(dispatch).not.toHaveBeenCalled()
        const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
        expect((await query.graph({
          entity: "order_fulfillment", filters: { order_id: orderId }, fields: ["fulfillment_id"],
        })).data).toHaveLength(0)
      } finally {
        dispatch.mockRestore()
      }
      expect(await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })).toHaveLength(1)
    },
  )

  it("rejects a direct unverified completion, cart edit, wallet request, and session replacement", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const winners = await Promise.all([startSep(cart.id, customer.id), startSep(cart.id, customer.id)])
    expect(new Set(winners.map(({ id }) => id)).size).toBe(1)
    const { collection, session } = await attachSepSession(winners[0])

    const storeRequests = [
      [`/store/carts/${cart.id}/complete`, { verify_status: "success" }],
      [`/store/carts/${cart.id}`, { email: "changed@example.test" }],
      [`/store/carts/${cart.id}/complete-with-store-credit`, {}],
      [`/store/payment-collections/${collection.id}/payment-sessions`, { provider_id: "pp_system_default" }],
    ] as const
    for (const [path, body] of storeRequests) {
      const response = await post(path, body, customer.token)
      expect(response.status).toBe(409)
      await response.text()
    }

    // Also invoke Medusa itself so passing middleware alone cannot satisfy this test.
    const ledgerBefore = await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })
    const completion = await completeCartWorkflow(app.container).run({
      input: { id: cart.id }, throwOnError: false,
    })
    const authorization = await Promise.allSettled([
      app.container.resolve(Modules.PAYMENT).authorizePaymentSession(session.id, {}),
    ])
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const orders = await ordersFor(cart.id)
    const transactions = orders.length ? (await query.graph({
      entity: "order", fields: ["transactions.id"], filters: { id: orders.map(({ order_id }) => order_id) },
    })).data.flatMap((order) => order.transactions ?? []) : []
    const updated = await app.container.resolve(Modules.PAYMENT).retrievePaymentCollection(collection.id, { relations: ["payments", "payment_sessions"] })
    const storedCart = await app.container.resolve(Modules.CART).retrieveCart(cart.id)
    const ledger = await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })
    expect({
      workflowState: completion.transaction.getState(),
      errors: completion.errors.map(({ error }) => error),
      orderId: completion.result?.id,
      authorization: authorization[0].status,
      orders: orders.length,
      transactions: transactions.length,
      completed: Boolean(storedCart.completed_at),
      payments: updated.payments?.length,
      sessions: updated.payment_sessions?.map(({ id, status }) => ({ id, status })),
      ledger: ledger.map(({ id }) => id).sort(),
    }).toEqual({
      workflowState: "reverted",
      errors: expect.arrayContaining([expect.objectContaining({ type: "conflict", message: expect.stringContaining("پرداخت") })]),
      orderId: undefined,
      authorization: "rejected",
      orders: 0,
      transactions: 0,
      completed: false,
      payments: 0,
      sessions: [{ id: session.id, status: "requires_more" }],
      ledger: ledgerBefore.map(({ id }) => id).sort(),
    })
  })

  it("blocks Admin fulfillment while core checkout has linked the order but has no payment row", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const start = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)
    expect(start.status).toBe(200)
    const { result_id: id, payment_url: link } = await start.json()
    const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
    expect(payment.status).toBe(303)
    expect((await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })).status).toBe(302)
    const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-prepayment-${randomUUID()}@example.test` })
    const token = generateJwtToken(
      { actor_id: admin.id, actor_type: "user", auth_identity_id: "test-user" },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
    const payments = app.container.resolve(Modules.PAYMENT)
    let release!: () => void
    let entered!: () => void
    const authorization = new Promise<void>((resolve) => { entered = resolve })
    const gate = new Promise<void>((resolve) => { release = resolve })
    const authorize = payments.authorizePaymentSession.bind(payments)
    const fault = jest.spyOn(payments, "authorizePaymentSession").mockImplementationOnce(async (...args) => {
      entered()
      await gate
      return authorize(...args)
    })
    const fulfillment = app.container.resolve(Modules.FULFILLMENT)
    const dispatch = jest.spyOn(fulfillment, "createFulfillment")
    const completion = reconcileFixtureSep(app.container, id, new Date())
    try {
      await Promise.race([authorization, completion.then(() => { throw new Error("Checkout finished before authorization") })])
      const [link] = await ordersFor(cart.id)
      const order = await app.container.resolve(Modules.ORDER).retrieveOrder(link.order_id, { relations: ["items"] })
      const attempt = await checkoutAdmissions(app.container).retrieveCheckoutAdmission(id)
      const collection = await payments.retrievePaymentCollection(attempt.payment_collection_id!, { relations: ["payments"] })
      expect(collection.payments).toHaveLength(0)
      const denied = await post(`/admin/orders/${order.id}/fulfillments`, {
        items: [{ id: order.items![0].id, quantity: 1 }],
      }, token)
      expect(denied.status).toBe(400)
      expect(await denied.json()).toMatchObject({ type: "not_allowed" })
      expect(dispatch).not.toHaveBeenCalled()
      const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
      expect((await query.graph({
        entity: "order_fulfillment", fields: ["fulfillment_id"], filters: { order_id: order.id },
      })).data).toHaveLength(0)
    } finally {
      release()
      await completion
      fault.mockRestore()
      dispatch.mockRestore()
    }
    expect((await checkoutAdmissions(app.container).retrieveCheckoutAdmission(id)).status).toBe("applied")
    expect(await ordersFor(cart.id)).toHaveLength(1)
  })

  it("resumes an existing order before capture and permits neither a native refund nor Admin cancellation", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const attempt = await startSep(cart.id, customer.id)
    const { collection, session } = await attachSepSession(attempt)
    await writeTestGatewayEvidence(attempt.id)

    await checkoutOwner.run({ id: attempt.id, method: "sep" }, () => completeCartWorkflow(app.container).run({ input: { id: cart.id } }))
    const before = await app.container.resolve(Modules.PAYMENT).retrievePaymentCollection(collection.id, { relations: ["payments", "payments.captures"] })
    expect(before.payments).toHaveLength(1)
    expect(before.payments?.[0].captures).toHaveLength(0)
    await recoverSyntheticCheckpoint(attempt.id)

    const run = () => completeVerifiedSepWorkflow(app.container).run({ input: { attempt_id: attempt.id } })
    const results = await Promise.all([run(), run()])
    expect(results[0].result.status).toBe("applied")
    expect(results[1].result).toEqual(results[0].result)
    expect(await ordersFor(cart.id)).toHaveLength(1)

    const confirmed = await app.container.resolve(Modules.PAYMENT).retrievePaymentCollection(collection.id, {
      relations: ["payments", "payments.payment_session", "payments.captures"],
    })
    expect(confirmed.payments).toHaveLength(1)
    const payment = confirmed.payments![0]
    expect(payment.payment_session?.id).toBe(session.id)
    expect(payment.captures).toHaveLength(1)
    expect(Number(payment.captures?.[0].amount)).toBe(amount)
    expect(await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })).toHaveLength(1)

    const actor = await app.container.resolve(Modules.USER).createUsers({ email: `sep-admin-${randomUUID()}@example.test` })
    const adminToken = generateJwtToken(
      { actor_id: actor.id, actor_type: "user", auth_identity_id: "test-user" },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
    const cancellation = await post(`/admin/orders/${results[0].result.order_id}/cancel`, {}, adminToken)
    expect(cancellation.status).toBe(400)
    const refund = await post(`/admin/payments/${payment.id}/refund`, { amount }, adminToken)
    expect(refund.status).toBe(400)
    const order = await app.container.resolve(Modules.ORDER).retrieveOrder(results[0].result.order_id!)
    expect(order.status).not.toBe("canceled")
    expect((await app.container.resolve(Modules.PAYMENT).retrievePayment(payment.id, { relations: ["refunds"] })).refunds).toHaveLength(0)
  })

  it("recovers one order transaction after the full capture has committed", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const attempt = await startSep(cart.id, customer.id)
    const { collection } = await attachSepSession(attempt)
    await writeTestGatewayEvidence(attempt.id)
    const owner = { id: attempt.id, method: "sep" } as const
    await checkoutOwner.run(owner, () => completeCartWorkflow(app.container).run({ input: { id: cart.id } }))
    const [order] = await ordersFor(cart.id)
    const payments = app.container.resolve(Modules.PAYMENT)
    const { payments: [payment] = [] } = await payments.retrievePaymentCollection(collection.id, { relations: ["payments"] })
    await checkoutAdmissions(app.container).updateCheckoutAdmissions({
      id: attempt.id, order_id: order.order_id, payment_id: payment.id,
    })
    // Inject the boundary after the payment module commits and before core order accounting.
    const captured = await checkoutOwner.run(owner, () => payments.capturePayment({ payment_id: payment.id, amount }))
    const captureId = captured.captures?.[0]?.id
    expect(captureId).toBeDefined()
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const captures = async () => {
      const { data } = await query.graph({ entity: "order", filters: { id: order.order_id }, fields: ["id", "transactions.*"] })
      return data[0]?.transactions?.filter((transaction) => transaction?.reference === "capture")
    }
    expect(await captures()).toHaveLength(0)
    await recoverSyntheticCheckpoint(attempt.id)
    const retry = () => completeVerifiedSepWorkflow(app.container).run({ input: { attempt_id: attempt.id } })
    expect((await Promise.all([retry(), retry()])).map(({ result }) => result.status)).toEqual(["applied", "applied"])
    const records = await captures()
    expect(records).toHaveLength(1)
    expect(records?.[0]).toMatchObject({ reference_id: captureId, currency_code: "irr" })
    expect(Number(records?.[0]?.amount)).toBe(amount)
    expect((await payments.retrievePayment(payment.id, { relations: ["captures"] })).captures?.map(({ id }) => id)).toEqual([captureId])
    expect(await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })).toHaveLength(1)
  })


  it("keeps unrelated accounting under review without creating a capture on retry", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const attempt = await startSep(cart.id, customer.id)
    const { collection } = await attachSepSession(attempt)
    await writeTestGatewayEvidence(attempt.id)
    await checkoutOwner.run({ id: attempt.id, method: "sep" }, () =>
      completeCartWorkflow(app.container).run({ input: { id: cart.id } }))
    const [link] = await ordersFor(cart.id)
    const orders = app.container.resolve(Modules.ORDER)
    await orders.addOrderTransactions({
      order_id: link.order_id, amount, currency_code: "irr", reference: "capture", reference_id: "cap_unrelated",
    })
    const retry = () => completeVerifiedSepWorkflow(app.container).run({ input: { attempt_id: attempt.id } })
    expect((await retry()).result.status).toBe("review")
    expect((await retry()).result.status).toBe("review")
    const payments = app.container.resolve(Modules.PAYMENT)
    const { payments: [payment] = [] } = await payments.retrievePaymentCollection(collection.id, { relations: ["payments", "payments.captures"] })
    expect(payment.captures).toHaveLength(0)
    expect(await orders.listOrderTransactions({ order_id: link.order_id })).toEqual([
      expect.objectContaining({ reference_id: "cap_unrelated" }),
    ])
  })

  it.each(["partial", "excess", "unrelated"] as const)("keeps a %s Medusa capture under review without a second capture", async (scenario) => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const attempt = await startSep(cart.id, customer.id)
    const { collection } = await attachSepSession(attempt)
    await writeTestGatewayEvidence(attempt.id)

    const owner = { id: attempt.id, method: "sep" } as const
    await checkoutOwner.run(owner, () => completeCartWorkflow(app.container).run({ input: { id: cart.id } }))
    const [orderLink] = await ordersFor(cart.id)
    const payments = app.container.resolve(Modules.PAYMENT)
    const { payments: [payment] = [] } = await payments.retrievePaymentCollection(collection.id, { relations: ["payments"] })
    await checkoutAdmissions(app.container).updateCheckoutAdmissions({
      id: attempt.id, order_id: orderLink.order_id, payment_id: payment.id,
    })
    let capturePaymentId = payment.id
    if (scenario === "unrelated") {
      const session = await payments.createPaymentSession(collection.id, { amount, currency_code: "irr", provider_id: "pp_system_default", data: {} })
      capturePaymentId = (await payments.authorizePaymentSession(session.id, {})).id
    }
    await checkoutOwner.run(owner, () => capturePaymentWorkflow(app.container).run({
      input: { payment_id: capturePaymentId, amount: amount / 2 },
    }))
    const before = await payments.retrievePayment(capturePaymentId, { relations: ["captures"] })
    const captureId = before.captures![0].id
    if (scenario === "excess") {
      // Core refuses an excessive capture. Inject historical inconsistency
      // in the isolated fixture after the real workflow has made the record.
      const knex = app.container.resolve<{ raw(sql: string, bindings: (number | string)[]): Promise<unknown> }>(ContainerRegistrationKeys.PG_CONNECTION)
      await knex.raw("update capture set amount = ?, raw_amount = jsonb_set(raw_amount, '{value}', to_jsonb(?::text)) where id = ?", [
        amount + 1, String(amount + 1), captureId,
      ])
    }

    const retry = () => completeVerifiedSepWorkflow(app.container).run({ input: { attempt_id: attempt.id } })
    expect((await retry()).result.status).toBe("review")
    expect((await retry()).result.status).toBe("review")
    expect(await ordersFor(cart.id)).toHaveLength(1)
    await withSettlementOperator(attempt.id, customer.token, "reconcile_incomplete_capture", async (check, history) => {
      const before = await settlementRecords(customer, collection.id, cart.id, orderLink.order_id)
      expect((await Promise.all([check(), check()])).map(({ status }) => status)).toEqual([409, 409])
      expect(await settlementRecords(customer, collection.id, cart.id, orderLink.order_id)).toEqual(before)
      expect(await (await history()).json()).toMatchObject({ checks: [{ outcome: "held" }] })
    })
    const after = await payments.retrievePayment(capturePaymentId, { relations: ["captures"] })
    expect(after.captures?.map(({ id }) => id)).toEqual([captureId])
    expect(Number(after.captures?.[0].amount)).toBe(scenario === "excess" ? amount + 1 : amount / 2)
    const accounting = await app.container.resolve(Modules.ORDER).listOrderTransactions({ order_id: orderLink.order_id })
    expect(accounting.filter((transaction) => transaction.reference === "capture")).toHaveLength(1)
    if (scenario === "unrelated") {
      expect((await payments.retrievePayment(payment.id, { relations: ["captures"] })).captures).toHaveLength(0)
    }
    expect(await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })).toHaveLength(1)
  })


  it("blocks SEP before session creation when wallet checkout admitted the cart first", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const locking = app.container.resolve(Modules.LOCKING)
    const admissions = checkoutAdmissions(app.container)
    let response: Promise<Response> | undefined
    await locking.execute(`wallet-settlement:${customer.id}:irr`, async () => {
      response = post(`/store/carts/${cart.id}/complete-with-store-credit`, { quote_revision }, customer.token)
      const deadline = Date.now() + 4_000
      while (!(await admissions.activeForCart(cart.id)) && Date.now() < deadline) await wait(25)
      expect((await admissions.activeForCart(cart.id))?.method).toBe("wallet")
      await expect(startSep(cart.id, customer.id)).rejects.toThrow("Wallet owns cart")
      expect(await admissions.listCheckoutAdmissions({ cart_id: cart.id, method: "sep" })).toHaveLength(0)
      expect((await loadSepCart(app.container, cart.id))?.payment_collection).toBeFalsy()
    }, { timeout: 15 })

    expect((await response)?.status).toBe(201)
    const [order] = await ordersFor(cart.id)
    const orderId = order.order_id
    for (const suffix of ["sep-payment", "complete-with-store-credit"]) {
      const retried = await post(`/store/carts/${cart.id}/${suffix}`, {}, customer.token)
      expect(retried.status).toBe(200)
      expect(await retried.json()).toMatchObject({
        checkout_outcome: { method: "wallet", status: "confirmed", order_id: orderId, result_id: null },
      })
    }
    expect(await admissions.listCheckoutAdmissions({ cart_id: cart.id, method: "sep" })).toHaveLength(0)
    expect((await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id }))
      .filter((transaction) => transaction.type === "debit")).toHaveLength(1)
    expect(await ordersFor(cart.id)).toHaveLength(1)
  })

  it("allows exactly one wallet debit and paid order across competing carts", async () => {
    const customer = await customerFixture()
    const first = await cartFixture(customer)
    const second = await cartFixture(customer)
    const [firstQuote, secondQuote] = await Promise.all([
      refreshQuote(first.id, customer.token),
      refreshQuote(second.id, customer.token),
    ])
    const walletCheckout = (id: string, quote_revision: string) =>
      post(`/store/carts/${id}/complete-with-store-credit`, { quote_revision }, customer.token)
    const responses = await Promise.all([walletCheckout(first.id, firstQuote), walletCheckout(second.id, secondQuote)])
    expect(responses.filter((response) => response.status === 201)).toHaveLength(1)
    const orders = [...await ordersFor(first.id), ...await ordersFor(second.id)]
    expect(orders).toHaveLength(1)
    const entries = await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })
    const debits = entries.filter(({ type }) => type === "debit")
    expect(debits).toHaveLength(1)
    expect(Number(debits[0].amount)).toBe(amount)
    expect(Number((await customer.storeCredit.retrieveAccountStats({ account_id: customer.wallet.id })).balance)).toBe(0)
    const order = await app.container.resolve(Modules.ORDER).retrieveOrder(orders[0].order_id)
    expect(order.metadata?.store_credit_debit_transaction_id).toBe(debits[0].id)

    const eligibility = () => fetch(`${app.baseUrl}/store/orders/${order.id}/cancel-to-wallet`, {
      headers: { "x-publishable-api-key": publishableKey, Authorization: `Bearer ${customer.token}` },
    })
    expect(await (await eligibility()).json()).toEqual({ eligible: true })
    const cancellations = app.container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
    const audit = await cancellations.createOrderCancellations({
      order_id: order.id, customer_id: customer.id, amount, currency_code: "irr", status: "pending",
      store_credit_account_id: customer.wallet.id,
    })
    const [committed] = await customer.storeCredit.creditAccounts([{
      account_id: customer.wallet.id, amount, reference: "order_cancellation",
      reference_id: `order_cancellation_refund:${order.id}`,
    }])
    // Simulate interruption after the ledger commits and before the audit stores its ID.
    const cancellation = await post(`/store/orders/${order.id}/cancel-to-wallet`, {}, customer.token)
    expect(cancellation.status).toBe(200)
    expect((await cancellations.retrieveOrderCancellation(audit.id)).store_credit_transaction_id).toBe(committed.id)
    expect(await (await eligibility()).json()).toEqual({ eligible: false })
    // Simulate cancellation and metadata committed before the audit finalize response.
    await cancellations.updateOrderCancellations({ id: audit.id, status: "failed" })
    const recovered = await post(`/store/orders/${order.id}/cancel-to-wallet`, {}, customer.token)
    expect(recovered.status).toBe(200)
    expect(await recovered.json()).toMatchObject({ already_processed: true, store_credit: { transaction_id: committed.id } })
    expect((await cancellations.retrieveOrderCancellation(audit.id)).status).toBe("completed")
    const after = await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })
    expect(after.filter(({ reference }) => reference === "order_cancellation")).toHaveLength(1)
    expect(Number((await customer.storeCredit.retrieveAccountStats({ account_id: customer.wallet.id })).balance)).toBe(amount)
  })
})
