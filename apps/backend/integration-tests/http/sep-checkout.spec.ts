import { reconcileSepPayment, signalSep } from "../../src/workflows/cart/reconcile-sep"
import { createLiveCheckoutSepAdapter } from "../../src/workflows/cart/reconcile-live-sep"
import { resolveOriginalCheckoutSep } from "../../src/workflows/cart/resolve-original-sep"
import { jibimoClient, SepGatewayError } from "../../src/modules/payment-sep/jibimo-client"
import { sepIssuanceTiming } from "../../src/modules/payment-sep/reconciliation-timing"
import { reconcileSepFollowUp } from "../../src/workflows/order/reconcile-sep-follow-up"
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
    })
    await restartSepWorker(attemptId)
  }

  async function assignLegacy24hSchedule(
    admissions: ReturnType<typeof checkoutAdmissions>,
    id: string,
  ) {
    const attempt = await admissions.retrieveCheckoutAdmission(id)
    const due = new Date(attempt.verified_at!.getTime() + 24 * 60 * 60_000)
    await admissions.updateCheckoutAdmissions({
      id,
      follow_up_due_at: due,
      next_check_at: due,
      follow_up_control: null,
    })
    return admissions.retrieveCheckoutAdmission(id)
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
      { actor_id: id, actor_type: "user", auth_identity_id: "test-user", app_metadata: { roles: ["role_super_admin"] } },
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

  it("issues one fixture SEP link and restricts the pending result to its owner", async () => {
    const owner = await customerFixture()
    const other = await customerFixture()
    const cart = await cartFixture(owner)
    const path = `/store/carts/${cart.id}/sep-payment`
    const quote_revision = await refreshQuote(cart.id, owner.token)
    const responses = await Promise.all([post(path, { quote_revision }, owner.token), post(path, { quote_revision }, owner.token)])
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409])
    const first = await responses.find((response) => response.status === 200)!.json()
    const second = await responses.find((response) => response.status === 409)!.json()
    expect(first).toMatchObject({ status: "ready", result_id: expect.any(String), payment_url: expect.any(String) })
    expect(second).toMatchObject({ attempt_id: first.result_id, code: "SEP_PAYMENT_ATTEMPT_BLOCKED", retry_wait_seconds: expect.any(Number) })
    const admissions = checkoutAdmissions(app.container)
    const [issued] = await admissions.listSepGatewayFixtures({ attempt_id: first.result_id })
    expect(await admissions.findSepTransactionClaim("fixture", issued.id)).toMatchObject({
      attempt_id: first.result_id, purpose: "checkout", payable_link_key: expect.stringMatching(/^[a-f0-9]{64}$/),
    })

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
    const eventBus = app.container.resolve(Modules.EVENT_BUS)
    const emit = eventBus.emit.bind(eventBus)
    const dispatch = jest.spyOn(eventBus, "emit").mockImplementation(async (event, options) => {
      if (!Array.isArray(event) && event.name === "sep.checkout.callback-received") {
        throw new Error("Fixture event bus unavailable")
      }
      return emit(event, options)
    })
    try {
      expect((await fetch(callback, { redirect: "manual" })).status).toBe(302)
      expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ name: "sep.checkout.callback-received" }))
    } finally {
      dispatch.mockRestore()
    }
    const now = new Date()
    await reconcileFixtureSep(app.container, first.result_id, now)
    const deferred = await admissions.retrieveCheckoutAdmission(first.result_id)
    expect(deferred.next_check_at?.getTime()).toBeGreaterThan(now.getTime())
    expect((await fetch(callback, { redirect: "manual" })).status).toBe(302)
    expect((await admissions.retrieveCheckoutAdmission(first.result_id)).next_check_at).toEqual(deferred.next_check_at)
    const otherCart = await cartFixture(other)
    const otherQuote = await refreshQuote(otherCart.id, other.token)
    const collision = jest.spyOn(admissions, "createSepGatewayFixtures")
      .mockResolvedValueOnce(issued)
      .mockResolvedValueOnce(issued)
    try {
      const otherCheckout = await post(`/store/carts/${otherCart.id}/sep-payment`, { quote_revision: otherQuote }, other.token)
      expect(otherCheckout.status).toBe(409)
      const blocked = await otherCheckout.json()
      expect(blocked).toMatchObject({ code: "SEP_PAYMENT_ATTEMPT_BLOCKED" })
      expect(blocked).not.toHaveProperty("payment_url")
      expect(await admissions.retrieveCheckoutAdmission(blocked.attempt_id)).toMatchObject({
        active: true, status: "review", gateway_transaction_id: null,
      })

      const wallet = await post("/store/wallet/top-up/initiate", {
        amount, method: "sep", idempotency_key: `checkout_collision_${randomUUID()}`,
      }, other.token)
      expect(wallet.status).toBe(409)
      const heldTopUp = await wallet.json()
      expect(heldTopUp).toMatchObject({ code: "SEP_PAYMENT_ATTEMPT_BLOCKED", retry_wait_seconds: null })
      expect(heldTopUp).not.toHaveProperty("payment")
      const readTopUp = await fetch(`${app.baseUrl}/store/wallet/top-up/${heldTopUp.attempt_id}`, {
        headers: { "x-publishable-api-key": publishableKey, Authorization: `Bearer ${other.token}` },
      })
      expect(await readTopUp.json()).toMatchObject({
        top_up: { status: "processing", failure_reason: "transaction_claim_conflict", gateway_transaction_id: null },
      })
      expect(await admissions.findSepTransactionClaim("fixture", issued.id)).toMatchObject({
        attempt_id: first.result_id, purpose: "checkout",
      })
    } finally {
      collision.mockRestore()
    }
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
    const adminToken = generateJwtToken({ actor_id: admin.id, actor_type: "user", auth_identity_id: "fixture", app_metadata: { roles: ["role_super_admin"] } },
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
    const pay1 = await fetch(app.baseUrl + new URL(link1).pathname, { method: "POST", redirect: "manual" })
    expect(pay1.status).toBe(303)
    const preSettled = await admissions.retrieveCheckoutAdmission(settledId)
    await signalSep(app.container, preSettled.gateway_transaction_id!, true, preSettled.next_check_at ?? new Date())
    await reconcileFixtureSep(app.container, settledId, (await admissions.retrieveCheckoutAdmission(settledId)).next_check_at ?? new Date())
    const settled = await admissions.retrieveCheckoutAdmission(settledId)
    expect(settled.order_id).toBeTruthy()

    const quote2 = await refreshQuote(cart2.id, customer.token)
    const start2 = await post(`/store/carts/${cart2.id}/sep-payment`, { quote_revision: quote2 }, customer.token)
    expect(start2.status).toBe(200)
    const { result_id: noOrderId, payment_url: noOrderLink } = await start2.json()
    const noOrderAttempt = await admissions.retrieveCheckoutAdmission(noOrderId)
    expect(noOrderAttempt.order_id).toBeNull()

    const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-admin-pages-${randomUUID()}@example.test` })
    const adminToken = generateJwtToken({ actor_id: admin.id, actor_type: "user", auth_identity_id: "fixture", app_metadata: { roles: ["role_super_admin"] } },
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
      expect(await (await post(storePath, { quote_revision }, customer.token)).json()).toMatchObject({ code: "SEP_PAYMENT_ATTEMPT_BLOCKED", retry_wait_seconds: null })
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
        { actor_id: admin.id, actor_type: "user", auth_identity_id: randomUUID(), app_metadata: { roles: ["role_super_admin"] } },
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
      expect(await (await post(path, { quote_revision }, customer.token)).json()).toMatchObject({ code: "SEP_PAYMENT_ATTEMPT_BLOCKED", retry_wait_seconds: null })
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
        gateway_transaction_id: expect.any(String), payment_session_id: expect.any(String), inquiry_slots_completed: 1,
      })
      const response = await post(path, {}, customer.token)
      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ code: "SEP_PAYMENT_ATTEMPT_BLOCKED", attempt_id: attempt.id })
      expect(fault).toHaveBeenCalledTimes(1)
      expect(await ordersFor(cart.id)).toHaveLength(0)
      const paid = await fetch(app.baseUrl + new URL(recovered.gateway_link!).pathname, { method: "POST", redirect: "manual" })
      expect(paid.status).toBe(303)
      await signalSep(app.container, recovered.gateway_transaction_id!, true, recovered.next_check_at!)
      await reconcileFixtureSep(app.container, attempt.id, (await admissions.retrieveCheckoutAdmission(attempt.id)).next_check_at!)
      const applied = await admissions.retrieveCheckoutAdmission(attempt.id)
      expect(applied).toMatchObject({ status: "applied", order_id: expect.any(String) })
      await reconcileFixtureSep(app.container, attempt.id, applied.follow_up_due_at!)
      const midFollowUp = await admissions.retrieveCheckoutAdmission(attempt.id)
      await reconcileFixtureSep(app.container, attempt.id, midFollowUp.next_check_at!)
      expect((await admissions.retrieveCheckoutAdmission(attempt.id)).follow_up_passed_at).toBeTruthy()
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
    expect(retried.status).toBe(409)
    expect(await retried.json()).toMatchObject({ attempt_id: attempt.id, code: "SEP_PAYMENT_ATTEMPT_BLOCKED" })
    expect(await admissions.retrieveCheckoutAdmission(attempt.id)).toMatchObject({
      payment_session_id: session.id, gateway_transaction_id: attempt.gateway_transaction_id,
    })
    expect(await admissions.listSepGatewayFixtures({ attempt_id: attempt.id })).toHaveLength(1)
    expect(await ordersFor(cart.id)).toHaveLength(0)
  })

  it("allows evidence-backed legacy cancellation only through the dedicated checkout grant", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const path = `/store/carts/${cart.id}/sep-payment`
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const { result_id: id } = await (await post(path, { quote_revision }, customer.token)).json()
    const admissions = checkoutAdmissions(app.container)
    const attempt = await admissions.retrieveCheckoutAdmission(id)
    await admissions.updateCheckoutAdmissions({ id, status: "review", next_check_at: null, link_issued_at: null, link_expires_at: null })
    await admissions.updateSepGatewayFixtures({ id: attempt.gateway_transaction_id!, closed_at: new Date() })
    const actor = await app.container.resolve(Modules.USER).createUsers({ email: `original-checkout-${randomUUID()}@example.test` })
    const token = generateJwtToken({ actor_id: actor.id, actor_type: "user", auth_identity_id: "fixture", app_metadata: { roles: ["role_super_admin"] } },
      { secret: "sep-test-jwt", expiresIn: "10m" })
    const adminPath = `/admin/sep-attempts/${id}/original-resolution`
    const oldGrant = process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS
    try {
      process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS = ""
      expect((await post(adminPath, { action: "recheck" }, token)).status).toBe(403)
      process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS = actor.id
      const rejected = {
        action: "reject", decision_id: randomUUID(), evidence_call_id: "missing", reason: "Fixture closed unpaid",
      }
      expect((await post(adminPath, rejected, token)).status).toBe(409)
      const recheck = await post(adminPath, { action: "recheck" }, token)
      expect(recheck.status).toBe(200)
      rejected.evidence_call_id = (await recheck.json()).evidence_call_id
      const decisions = await Promise.all([post(adminPath, rejected, token), post(adminPath, rejected, token)])
      expect(decisions.map((response) => response.status)).toEqual([204, 204])
      expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({
        status: "released", active: false, original_resolution: { actor_id: actor.id, ...rejected },
      })
      await admissions.updateSepGatewayCalls({
        id: rejected.evidence_call_id, requested_at: new Date(Date.now() - 15_001),
      })
      await admissions.updateSepGatewayFixtures({
        id: attempt.gateway_transaction_id!, paid_at: new Date(), verified_at: new Date(),
      })
      expect((await post(adminPath, { action: "recheck" }, token)).status).toBe(200)
      expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({
        status: "released", active: false, gateway_disputed_at: expect.any(Date),
        original_resolution: { actor_id: actor.id, ...rejected },
      })
      expect(await ordersFor(cart.id)).toHaveLength(0)
    } finally {
      if (oldGrant === undefined) delete process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS
      else process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS = oldGrant
    }
  })

  it.each([false, true])("re-inquires on the original checkout transaction after a failed Verify (worker loss=%s)", async (workerLoss) => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const response = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)
    expect(response.status).toBe(200)
    const { result_id: id } = await response.json()
    const admissions = checkoutAdmissions(app.container)
    const original = await admissions.retrieveCheckoutAdmission(id)
    const now = original.next_check_at!
    await admissions.updateCheckoutAdmissions({ id, callback_received_at: new Date(now.getTime() - 1) })
    const evidence = { trx: original.gateway_transaction_id!, amount, terminal: null }
    const inquire = jest.fn()
      .mockResolvedValueOnce({ ...evidence, status: 0, state: 99 })
      .mockResolvedValue({ ...evidence, status: 1, state: 100 })
    const verify = jest.fn().mockRejectedValue(new SepGatewayError("unknown", 424, "temporary_outage"))
    const finish = admissions.finishSepGatewayCall.bind(admissions)
    if (workerLoss) {
      const checkpoint = jest.spyOn(admissions, "finishSepGatewayCall").mockImplementation(async (...args) => {
        if (args[1].http_status === 424) throw new Error("Worker interrupted before persisting Verify")
        return finish(...args)
      })
      try {
        await expect(reconcileSepPayment(app.container, id, now, { inquire, verify }))
          .rejects.toThrow("Worker interrupted before persisting Verify")
      } finally {
        checkpoint.mockRestore()
      }
    } else {
      await reconcileSepPayment(app.container, id, now, { inquire, verify })
    }
    const pending = await admissions.retrieveCheckoutAdmission(id)
    expect(pending).toMatchObject({ inquiry_slots_completed: workerLoss ? 0 : 1, status: "reserved" })
    await Promise.all([
      reconcileSepPayment(app.container, id, pending.next_check_at!, { inquire, verify }),
      reconcileSepPayment(app.container, id, pending.next_check_at!, { inquire, verify }),
    ])
    expect(inquire).toHaveBeenCalledTimes(2)
    expect(inquire.mock.calls[1][0].gateway_transaction_id).toBe(evidence.trx)
    expect(verify).toHaveBeenCalledTimes(1)
    expect(await ordersFor(cart.id)).toHaveLength(1)
    expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({ status: "applied", inquiry_slots_completed: workerLoss ? 1 : 2 })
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
      const initial = await admissions.retrieveCheckoutAdmission(id)
      let now = initial.next_check_at!
      expect(initial.link_expires_at!.getTime() - initial.link_issued_at!.getTime()).toBe(600_000)
      expect(now.getTime() - initial.link_issued_at!.getTime()).toBe(660_000)
      await reconcileFixtureSep(app.container, id, new Date(now.getTime() - 1))
      expect(fault).not.toHaveBeenCalled()
      for (let retry = 1; retry <= SEP_RETRY_LIMIT; retry++) {
        await Promise.all([reconcileFixtureSep(app.container, id, now), reconcileFixtureSep(app.container, id, now)])
        const attempt = await admissions.retrieveCheckoutAdmission(id)
        expect(attempt.inquiry_slots_completed).toBe(retry)
        if (retry < SEP_RETRY_LIMIT) {
          const [last] = await admissions.listSepGatewayCalls({ attempt_id: id }, { order: { completed_at: "DESC" }, take: 1 })
          expect(attempt.next_check_at!.getTime() - last.completed_at!.getTime()).toBe(15_000)
          now = attempt.next_check_at!
        }
      }
      expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({ status: "review", active: true, next_check_at: null })
      expect(fault).toHaveBeenCalledTimes(SEP_RETRY_LIMIT)
      expect(await ordersFor(cart.id)).toHaveLength(0)
      expect(await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })).toHaveLength(1)
    } finally {
      fault.mockRestore()
    }
  })

  it("holds checkout for review after exhaustion and never opens a fourth slot on callback replay", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const path = `/store/carts/${cart.id}/sep-payment`
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const { result_id: id } = await (await post(path, { quote_revision }, customer.token)).json()
    const admissions = checkoutAdmissions(app.container)
    for (let slot = 0; slot < SEP_RETRY_LIMIT; slot++) {
      const current = await admissions.retrieveCheckoutAdmission(id)
      await reconcileSepPayment(app.container, id, current.next_check_at!, {
        inquire: async () => null, verify: async () => null,
      })
    }
    const before = await admissions.retrieveCheckoutAdmission(id)
    expect(before).toMatchObject({ active: true, status: "review", next_check_at: null })
    expect(await (await post(path, {}, customer.token)).json()).toMatchObject({
      attempt_id: id, code: "SEP_PAYMENT_ATTEMPT_BLOCKED", retry_wait_seconds: null,
    })
    expect((await post(`/store/carts/${cart.id}/complete-with-store-credit`, {}, customer.token)).status).toBe(409)
    const callback = app.baseUrl + `/payment/gateways/sep/callback?trx=${before.gateway_transaction_id}`
    const callbacks = await Promise.all(Array.from({ length: 5 }, () => fetch(callback, { redirect: "manual" })))
    expect(callbacks.every((response) => response.status === 302)).toBe(true)
    expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({
      status: "review", inquiry_slots_completed: 3, callback_received_at: expect.any(Date),
    })
    expect(await admissions.listSepGatewayCalls({ attempt_id: id })).toHaveLength(3)
    expect(await ordersFor(cart.id)).toHaveLength(0)
  })

  it("releases an expired unpaid reservation and reprices the replacement", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const path = `/store/carts/${cart.id}/sep-payment`
    const quote1 = await refreshQuote(cart.id, customer.token)
    const { result_id: id } = await (await post(path, { quote_revision: quote1 }, customer.token)).json()
    const admissions = checkoutAdmissions(app.container)
    const [fixture] = await admissions.listSepGatewayFixtures({ attempt_id: id })
    const now = (await admissions.retrieveCheckoutAdmission(id)).next_check_at!
    await reconcileFixtureSep(app.container, id, new Date(now.getTime() - 1))
    expect(await admissions.activeForCart(cart.id)).toMatchObject({ id })
    expect(await (await post(path, {}, customer.token)).json()).toMatchObject({ attempt_id: id, code: "SEP_PAYMENT_ATTEMPT_BLOCKED" })
    await reconcileFixtureSep(app.container, id, (await admissions.retrieveCheckoutAdmission(id)).next_check_at!)
    expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({
      active: false, status: "released", gateway_evidence: {
        trx: fixture.id, expired_unpaid: true, no_outstanding_payment: true,
      },
    })
    const quote2 = await refreshQuote(cart.id, customer.token)
    expect(await (await post(path, { quote_revision: quote2 }, customer.token)).json()).toMatchObject({ status: "ready", result_id: expect.not.stringMatching(id) })
    expect(await admissions.listSepGatewayFixtures({ attempt_id: id })).toHaveLength(1)
    const read = await fetch(`${app.baseUrl}/store/payment/results/${id}`, {
      headers: { "x-publishable-api-key": publishableKey, Authorization: `Bearer ${customer.token}` },
    })
    expect(await read.json()).toMatchObject({ status: "failed", message: expect.stringContaining("پایان رسید") })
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
      expect(payment.status).toBe(303)
      await signalSep(app.container, attempt.gateway_transaction_id!, true, new Date())
      for (let failure = 0; failure < failures; failure++) {
        const current = await admissions.retrieveCheckoutAdmission(id)
        await expect(reconcileFixtureSep(app.container, id, new Date(Math.max(Date.now(), current.next_check_at!.getTime())))).rejects.toThrow("Binding interrupted")
      }
    } finally {
      fault.mockRestore()
    }
    const before = await admissions.retrieveCheckoutAdmission(id!)
    expect(before).toMatchObject({ status: "verified", inquiry_slots_completed: 1, local_retry_count: failures,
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
    expect(after).toMatchObject({ status: "applied", inquiry_slots_completed: 1, local_retry_count: failures, follow_up_due_at: before.follow_up_due_at })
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
    expect(due.getTime() - before.verified_at!.getTime()).toBe(30 * 60_000)
    const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-early-inquiry-${randomUUID()}@example.test` })
    const token = generateJwtToken(
      { actor_id: admin.id, actor_type: "user", auth_identity_id: "test-user", app_metadata: { roles: ["role_super_admin"] } },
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
      order_id: before.order_id, follow_up_due_at: due, next_check_at: null,
    })
    expect((await admissions.retrieveCheckoutAdmission(id)).follow_up_passed_at).toBeTruthy()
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
        await context.route("**/*", (route: { request(): { url(): string }; continue(): Promise<void>; abort(): Promise<void> }) => {
          const url = new URL(route.request().url())
          const fixtureRedirect = url.origin === app.baseUrl && url.pathname.startsWith("/payment/gateways/sep/fixture/")
          return url.origin === origin || fixtureRedirect ? route.continue() : route.abort()
        })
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
        const adminToken = generateJwtToken({ actor_id: admin.id, actor_type: "user", auth_identity_id: "fixture", app_metadata: { roles: ["role_super_admin"] } },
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
        const admissions = checkoutAdmissions(app.container)
        const revision = await refreshQuote(staleCart.id, owner.token)
        const issued = await post(`/store/carts/${staleCart.id}/sep-payment`, { quote_revision: revision }, owner.token)
        expect(issued.status).toBe(200)
        const { result_id: priorId } = await issued.json()
        const prior = await admissions.retrieveCheckoutAdmission(priorId)

        await pay.click()
        await page.getByText(/پرداخت قبلی تا .* ثانیه دیگر بررسی می‌شود/).waitFor()
        expect(new URL(page.url()).pathname).toBe("/account/checkout")
        expect((await admissions.activeForCart(staleCart.id))?.id).toBe(priorId)

        await reconcileFixtureSep(app.container, priorId, prior.next_check_at!)
        await pay.click()
        for (let i = 0; i < 100; i++) {
          const attempt = await admissions.activeForCart(staleCart.id)
          if (attempt?.payment_session_id) break
          await wait(50)
        }
        const attempt = await admissions.activeForCart(staleCart.id)
        if (!attempt) throw new Error(`Storefront did not initiate SEP: ${(await page.locator("main").innerText()).slice(-800)}`)
        expect(attempt).toMatchObject({
          id: expect.not.stringMatching(priorId), method: "sep", status: "reserved",
          gateway_transaction_id: expect.any(String), payment_session_id: expect.any(String),
        })
        await page.waitForURL(/\/payment\/gateways\/sep\/fixture\/sepfx_/)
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

  it.each([29, 30])("processes the fixture callback at %i minutes after callback receipt", async (minutes) => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer, minutes === 29 ? 3 : 1)
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const response = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)
    expect(response.status).toBe(200)
    const { result_id: id, payment_url: link } = await response.json()
    const payment = await fetch(app.baseUrl + new URL(link).pathname, { method: "POST", redirect: "manual" })
    expect(payment.status).toBe(303)
    const admissions = checkoutAdmissions(app.container)
    const [fixture] = await admissions.listSepGatewayFixtures({ attempt_id: id })
    // Backdate only the fixture and callback clocks. The production-shaped gateway and
    // callback routes above still create and pay the transaction.
    const cbAt = new Date(Date.now() - 25 * 60 * 60_000)
    await admissions.updateSepGatewayFixtures({ id: fixture.id, paid_at: cbAt })
    const now = new Date(cbAt.getTime() + minutes * 60_000)
    await admissions.updateCheckoutAdmissions({ id, callback_received_at: cbAt, next_check_at: now })
    await Promise.all([reconcileFixtureSep(app.container, id, now), reconcileFixtureSep(app.container, id, now)])
    if (minutes === 30) {
      const slot1 = await admissions.retrieveCheckoutAdmission(id)
      expect(slot1).toMatchObject({ status: "reserved", inquiry_slots_completed: 1 })
      await reconcileFixtureSep(app.container, id, slot1.next_check_at!)
      const slot2 = await admissions.retrieveCheckoutAdmission(id)
      await reconcileFixtureSep(app.container, id, slot2.next_check_at!)
    }
    const callback = app.baseUrl + payment.headers.get("location")
    const callbacks = await Promise.all(Array.from({ length: 3 }, () => fetch(callback, { redirect: "manual" })))
    expect(callbacks.map(({ status }) => status)).toEqual([302, 302, 302])
    expect(new URL(callbacks[0].headers.get("location")!).searchParams.get("result_id")).toBe(id)
    const attempt = await admissions.retrieveCheckoutAdmission(id)
    expect(attempt.callback_received_at).toEqual(cbAt)
    expect(attempt.status).toBe(minutes === 29 ? "applied" : "review")
    expect(await ordersFor(cart.id)).toHaveLength(minutes === 29 ? 1 : 0)
    if (minutes === 29) {
      expect(attempt.gateway_terminal_code).toBeNull()
      const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-shipment-${randomUUID()}@example.test` })
      const token = generateJwtToken(
        { actor_id: admin.id, actor_type: "user", auth_identity_id: "test-user", app_metadata: { roles: ["role_super_admin"] } },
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
          expect((await admissions.retrieveCheckoutAdmission(id)).follow_up_passed_at).toBeNull()
          const afterCp1 = await admissions.retrieveCheckoutAdmission(id)
          await reconcileFixtureSep(app.container, id, afterCp1.next_check_at!)
          expect(inquiry.mock.calls.filter(([filter]) => filter?.id === fixture.id)).toHaveLength(2)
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
    const before = await assignLegacy24hSchedule(admissions, id)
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
    expect(paid.status).toBe(303)
    const admissions = checkoutAdmissions(app.container)
    const [fixture] = await admissions.listSepGatewayFixtures({ attempt_id: id })
    const backdated = new Date(Date.now() - 25 * 60 * 60_000)
    await admissions.updateSepGatewayFixtures({ id: fixture.id, paid_at: backdated })
    await admissions.updateCheckoutAdmissions({ id, callback_received_at: backdated, next_check_at: backdated })
    await reconcileFixtureSep(app.container, id, backdated)
    const before = await assignLegacy24hSchedule(admissions, id)
    const due = before.follow_up_due_at!
    const path = `/admin/orders/${before.order_id}/sep-shipment`
    const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-approval-${randomUUID()}@example.test` })
    const token = generateJwtToken({ actor_id: admin.id, actor_type: "user", auth_identity_id: "fixture", app_metadata: { roles: ["role_super_admin"] } },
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
      expect(paid.status).toBe(303)
      const [gateway] = await admissions.listSepGatewayFixtures({ attempt_id: id })
      const at = new Date(backdated + delay)
      await admissions.updateSepGatewayFixtures({ id: gateway.id, paid_at: at })
      await admissions.updateCheckoutAdmissions({ id, callback_received_at: at, next_check_at: at })
      await reconcileFixtureSep(app.container, id, at)
      overdue.push(await assignLegacy24hSchedule(admissions, id))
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
    const admissions = checkoutAdmissions(app.container)
    const [fixture] = await admissions.listSepGatewayFixtures({ attempt_id: id })
    const paidAt = new Date(Date.now() - 25 * 60 * 60_000)
    await admissions.updateSepGatewayFixtures({ id: fixture.id, paid_at: paidAt })
    await admissions.updateCheckoutAdmissions({ id, callback_received_at: paidAt, next_check_at: paidAt })
    await reconcileFixtureSep(app.container, id, paidAt)
    const attempt = await assignLegacy24hSchedule(admissions, id)
    expect(attempt.status).toBe("applied")

    const orderId = attempt.order_id!
    const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-inquiry-fault-${randomUUID()}@example.test` })
    const token = generateJwtToken(
      { actor_id: admin.id, actor_type: "user", auth_identity_id: "test-user", app_metadata: { roles: ["role_super_admin"] } },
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
      let attempt = await admissions.retrieveCheckoutAdmission(id)
      for (let retry = 0; attempt.status === "verified" && retry < 80; retry++) {
        await wait(25)
        attempt = await admissions.retrieveCheckoutAdmission(id)
      }
      expect(attempt.status).toBe("applied")
      attempt = await assignLegacy24hSchedule(admissions, id)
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
        { actor_id: admin.id, actor_type: "user", auth_identity_id: "test-user", app_metadata: { roles: ["role_super_admin"] } },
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
    const admin = await app.container.resolve(Modules.USER).createUsers({ email: `sep-prepayment-${randomUUID()}@example.test` })
    const token = generateJwtToken(
      { actor_id: admin.id, actor_type: "user", auth_identity_id: "test-user", app_metadata: { roles: ["role_super_admin"] } },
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
    const startAttempt = await checkoutAdmissions(app.container).retrieveCheckoutAdmission(id)
    await signalSep(app.container, startAttempt.gateway_transaction_id!, true, startAttempt.next_check_at ?? new Date())
    const completion = reconcileFixtureSep(app.container, id, (await checkoutAdmissions(app.container).retrieveCheckoutAdmission(id)).next_check_at ?? new Date())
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
      { actor_id: actor.id, actor_type: "user", auth_identity_id: "test-user", app_metadata: { roles: ["role_super_admin"] } },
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
    expect(await recovered.json()).toMatchObject({
      already_processed: false, store_credit: { transaction_id: committed.id },
    })
    const replay = await post(`/store/orders/${order.id}/cancel-to-wallet`, {}, customer.token)
    expect(replay.status).toBe(200)
    expect(await replay.json()).toMatchObject({
      already_processed: true, store_credit: { transaction_id: committed.id },
    })
    expect((await cancellations.retrieveOrderCancellation(audit.id)).status).toBe("completed")
    const after = await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id })
    expect(after.filter(({ reference }) => reference === "order_cancellation")).toHaveLength(1)
    expect(Number((await customer.storeCredit.retrieveAccountStats({ account_id: customer.wallet.id })).balance)).toBe(amount)
  })

  it("applies the bank-error retry policy for 424/-4/-6, mixed errors, prior 99, conflicts, and existing financial effects (ORDER-9)", async () => {
    const admissions = checkoutAdmissions(app.container)

    // 1. Two bodyless HTTP 424 responses on authenticated Inquiry for stored trx close eligible attempt as unpaid
    const c1 = await customerFixture()
    const cart1 = await cartFixture(c1)
    const q1 = await refreshQuote(cart1.id, c1.token)
    const { result_id: id1 } = await (await post(`/store/carts/${cart1.id}/sep-payment`, { quote_revision: q1 }, c1.token)).json()
    const a1 = await admissions.retrieveCheckoutAdmission(id1)
    const tStart1 = new Date(a1.link_issued_at!.getTime() + 60_000)
    await admissions.updateCheckoutAdmissions({ id: id1, next_check_at: tStart1 })
    const err424 = new SepGatewayError("unknown", 424, "temporary_outage")
    const inquire424 = jest.fn().mockRejectedValue(err424)
    await reconcileSepPayment(app.container, id1, tStart1, { inquire: inquire424, verify: jest.fn() })
    const mid1 = await admissions.retrieveCheckoutAdmission(id1)
    expect(mid1).toMatchObject({ active: true, status: "reserved", inquiry_slots_completed: 1 })
    expect(mid1.next_check_at!.getTime()).toBeLessThan(a1.link_issued_at!.getTime() + 660_000)
    await reconcileSepPayment(app.container, id1, mid1.next_check_at!, { inquire: inquire424, verify: jest.fn() })
    expect(await admissions.retrieveCheckoutAdmission(id1)).toMatchObject({
      active: false,
      status: "released",
      reconciliation_state: { bank_error_count: 2, terminal_outcome: "bank_error_unpaid" },
    })
    expect(await ordersFor(cart1.id)).toHaveLength(0)

    // 2. Mixed qualifying errors (-4 then -6) close unpaid; conflicting 424 retains hold in review
    const c2 = await customerFixture()
    const cart2 = await cartFixture(c2)
    const q2 = await refreshQuote(cart2.id, c2.token)
    const { result_id: id2 } = await (await post(`/store/carts/${cart2.id}/sep-payment`, { quote_revision: q2 }, c2.token)).json()
    const a2 = await admissions.retrieveCheckoutAdmission(id2)
    const trx2 = a2.gateway_transaction_id!
    const t2 = new Date(a2.link_issued_at!.getTime() + 60_000)
    await admissions.updateCheckoutAdmissions({ id: id2, next_check_at: t2 })
    const mixedAdapter = {
      inquire: jest.fn()
        .mockResolvedValueOnce({ trx: trx2, amount, terminal: null, status: 0, state: -4 })
        .mockResolvedValueOnce({ trx: trx2, amount, terminal: null, status: 0, state: -6 }),
      verify: jest.fn(),
    }
    await reconcileSepPayment(app.container, id2, t2, mixedAdapter)
    const mid2 = await admissions.retrieveCheckoutAdmission(id2)
    expect(mid2).toMatchObject({ active: true, status: "reserved", reconciliation_state: { bank_error_count: 1 } })
    await reconcileSepPayment(app.container, id2, mid2.next_check_at!, mixedAdapter)
    expect(await admissions.retrieveCheckoutAdmission(id2)).toMatchObject({
      active: false, status: "released", reconciliation_state: { bank_error_count: 2, terminal_outcome: "bank_error_unpaid" },
    })

    // Conflicting 424 partial evidence retains hold in review
    const cConflict = await customerFixture()
    const cartConflict = await cartFixture(cConflict)
    const qC = await refreshQuote(cartConflict.id, cConflict.token)
    const { result_id: idC } = await (await post(`/store/carts/${cartConflict.id}/sep-payment`, { quote_revision: qC }, cConflict.token)).json()
    const aC = await admissions.retrieveCheckoutAdmission(idC)
    await reconcileSepPayment(app.container, idC, aC.next_check_at!, {
      inquire: jest.fn().mockRejectedValue(
        new SepGatewayError("unknown", 424, "temporary_outage", false, undefined, 0, { trx: "other_trx", amount }),
      ),
      verify: jest.fn(),
    })
    expect(await admissions.retrieveCheckoutAdmission(idC)).toMatchObject({
      active: true, status: "review", gateway_disputed_at: expect.any(Date),
    })

    // 3. Prior 99 -> Verify bank error -> fresh Inquiry 99 -> 2nd Verify bank error closes unpaid
    const c3 = await customerFixture()
    const cart3 = await cartFixture(c3)
    const q3 = await refreshQuote(cart3.id, c3.token)
    const { result_id: id3 } = await (await post(`/store/carts/${cart3.id}/sep-payment`, { quote_revision: q3 }, c3.token)).json()
    const a3 = await admissions.retrieveCheckoutAdmission(id3)
    const trx3 = a3.gateway_transaction_id!
    const t3 = new Date(a3.link_issued_at!.getTime() + 60_000)
    const cbAt3 = new Date(t3.getTime() - 10_000)
    await admissions.updateCheckoutAdmissions({ id: id3, callback_received_at: cbAt3, next_check_at: t3 })
    const adapter3 = {
      inquire: jest.fn().mockResolvedValue({ trx: trx3, amount, terminal: null, status: 0, state: 99 }),
      verify: jest.fn()
        .mockRejectedValueOnce(err424)
        .mockResolvedValueOnce({ trx: trx3, amount, terminal: null, status: 0, state: -6 }),
    }
    await reconcileSepPayment(app.container, id3, t3, adapter3)
    const mid3 = await admissions.retrieveCheckoutAdmission(id3)
    expect(mid3).toMatchObject({ active: true, status: "reserved", reconciliation_state: { bank_error_count: 1 } })
    await reconcileSepPayment(app.container, id3, mid3.next_check_at!, adapter3)
    expect(adapter3.inquire).toHaveBeenCalledTimes(2)
    expect(adapter3.verify).toHaveBeenCalledTimes(2)
    expect(await admissions.retrieveCheckoutAdmission(id3)).toMatchObject({
      active: false, status: "released", reconciliation_state: { bank_error_count: 2, terminal_outcome: "bank_error_unpaid" },
    })

    // 4. Existing financial effect blocks release on 2nd bank error and enters review
    const c4 = await customerFixture()
    const cart4 = await cartFixture(c4)
    const q4 = await refreshQuote(cart4.id, c4.token)
    const { result_id: id4 } = await (await post(`/store/carts/${cart4.id}/sep-payment`, { quote_revision: q4 }, c4.token)).json()
    const a4 = await admissions.retrieveCheckoutAdmission(id4)
    await admissions.updateCheckoutAdmissions({ id: id4, wallet_credit_transaction_id: "sc_existing_guard" })
    await reconcileSepPayment(app.container, id4, a4.next_check_at!, { inquire: inquire424, verify: jest.fn() })
    const mid4 = await admissions.retrieveCheckoutAdmission(id4)
    await reconcileSepPayment(app.container, id4, mid4.next_check_at!, { inquire: inquire424, verify: jest.fn() })
    expect(await admissions.retrieveCheckoutAdmission(id4)).toMatchObject({
      active: true, status: "review", wallet_credit_transaction_id: "sc_existing_guard", gateway_disputed_at: expect.any(Date),
    })
  })

  it("executes the full 5-slot sequence (3 ordinary with 3rd bank error, 1 bank retry < +11 0/0, 1 reserved fallback >= +11) and blocks replay/reopen (ORDER-10)", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const quote_revision = await refreshQuote(cart.id, customer.token)
    const { result_id: id } = await (await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision }, customer.token)).json()
    const admissions = checkoutAdmissions(app.container)
    const initial = await admissions.retrieveCheckoutAdmission(id)
    const trx = initial.gateway_transaction_id!
    const issuedAt = initial.link_issued_at!
    const t1 = new Date(issuedAt.getTime() + 60_000)
    await admissions.updateCheckoutAdmissions({ id, next_check_at: t1 })

    const adapter = {
      inquire: jest.fn()
        // Slot 1: inconclusive timeout -> ordinary:2
        .mockRejectedValueOnce(new SepGatewayError("unknown", undefined, "timeout"))
        // Slot 2: inconclusive 503 -> ordinary:3
        .mockRejectedValueOnce(new SepGatewayError("unknown", 503, "temporary_outage"))
        // Slot 3: qualifying 424 with 25s Retry-After -> bank_error_retry:1
        .mockRejectedValueOnce(new SepGatewayError("unknown", 424, "temporary_outage", false, undefined, 25_000))
        // Slot 4 (bank_error_retry:1) before +11: matching 0/0 -> reserved_fallback:1 at +11
        .mockResolvedValueOnce({ trx, amount, terminal: null, status: 0, state: 0 })
        // Slot 5 (reserved_fallback:1) at +11: matching 0/0 -> expired_unpaid closure
        .mockResolvedValueOnce({ trx, amount, terminal: null, status: 0, state: 0 }),
      verify: jest.fn(),
    }

    await reconcileSepPayment(app.container, id, t1, adapter)
    const after1 = await admissions.retrieveCheckoutAdmission(id)
    expect(after1.inquiry_slots_completed).toBe(1)

    const t2 = new Date(issuedAt.getTime() + 120_000)
    await admissions.updateCheckoutAdmissions({ id, next_check_at: t2 })
    await reconcileSepPayment(app.container, id, t2, adapter)
    const after2 = await admissions.retrieveCheckoutAdmission(id)
    expect(after2.inquiry_slots_completed).toBe(2)

    const t3 = new Date(issuedAt.getTime() + 180_000)
    await admissions.updateCheckoutAdmissions({ id, next_check_at: t3 })
    await reconcileSepPayment(app.container, id, t3, adapter)
    const after3 = await admissions.retrieveCheckoutAdmission(id)
    expect(after3.inquiry_slots_completed).toBe(3)
    expect(after3.next_check_at!.getTime()).toBeLessThan(issuedAt.getTime() + 660_000)
    expect(after3.reconciliation_state).toMatchObject({
      bank_error_count: 1,
      pending_slot: { slot_id: "bank_error_retry:1", kind: "bank_error_retry" },
    })

    // Callback during bank_error_retry backoff cannot promote or reset deadline
    const cbDuringBackoff = await fetch(`${app.baseUrl}/payment/gateways/sep/callback?trx=${trx}`, { redirect: "manual" })
    expect(cbDuringBackoff.status).toBe(302)
    expect((await admissions.retrieveCheckoutAdmission(id)).next_check_at!.getTime()).toBe(after3.next_check_at!.getTime())

    // Run bank_error_retry:1 before +11 -> 0/0 retains hold and schedules single reserved_fallback:1 at +11
    await reconcileSepPayment(app.container, id, after3.next_check_at!, adapter)
    const after4 = await admissions.retrieveCheckoutAdmission(id)
    expect(after4).toMatchObject({
      active: true,
      status: "reserved",
      inquiry_slots_completed: 3,
      unpaid_poll_observed: true,
      reconciliation_state: {
        bank_error_retry_finalized: true,
        reserved_fallback_slot_id: "reserved_fallback:1",
        pending_slot: { slot_id: "reserved_fallback:1", kind: "reserved_fallback" },
      },
    })
    expect(after4.next_check_at!.getTime()).toBe(issuedAt.getTime() + 660_000)

    // Simulate worker interruption on reserved_fallback:1 and reclaim once under the lock
    await admissions.updateCheckoutAdmissions({
      id,
      inquiry_slot_started_at: after4.next_check_at!,
      reconciliation_state: {
        ...(after4.reconciliation_state as Record<string, unknown>),
        active_slot: { slot_id: "reserved_fallback:1", kind: "reserved_fallback", started_at: after4.next_check_at!.toISOString(), reclaimed: false },
      },
    })
    await Promise.all([
      reconcileSepPayment(app.container, id, after4.next_check_at!, adapter),
      reconcileSepPayment(app.container, id, after4.next_check_at!, adapter),
    ])
    const finalAttempt = await admissions.retrieveCheckoutAdmission(id)
    expect(finalAttempt).toMatchObject({
      active: false,
      status: "released",
      next_check_at: null,
      inquiry_slots_completed: 3,
      reconciliation_state: {
        reserved_fallback_finalized: true,
        terminal_outcome: "expired_unpaid",
      },
    })
    expect((finalAttempt.reconciliation_state as { slots: unknown[] }).slots).toHaveLength(5)
    expect(adapter.inquire).toHaveBeenCalledTimes(5)

    // Subsequent callbacks / job calls cannot schedule another slot or reopen
    await fetch(`${app.baseUrl}/payment/gateways/sep/callback?trx=${trx}`, { redirect: "manual" })
    await reconcileSepPayment(app.container, id, new Date(issuedAt.getTime() + 720_000), adapter)
    expect(adapter.inquire).toHaveBeenCalledTimes(5)
    expect((await admissions.retrieveCheckoutAdmission(id)).status).toBe("released")
  })

  it("handles 502 SEP_PAYMENT_ISSUANCE_FAILED, open-attempt 409 blocked replay, and quote conflict 409 (ORDER-11)", async () => {
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const admissions = checkoutAdmissions(app.container)
    const path = `/store/carts/${cart.id}/sep-payment`
    const quote1 = await refreshQuote(cart.id, customer.token)

    // 1. Fresh Request timeout -> 502 SEP_PAYMENT_ISSUANCE_FAILED, no payable URL, released hold
    const timeoutSpy = jest.spyOn(admissions, "createSepGatewayFixtures")
      .mockRejectedValueOnce(new SepGatewayError("unknown", undefined, "timeout"))
    try {
      const resTimeout = await post(path, { quote_revision: quote1 }, customer.token)
      expect(resTimeout.status).toBe(502)
      const bodyTimeout = await resTimeout.json()
      expect(bodyTimeout.code).toBe("SEP_PAYMENT_ISSUANCE_FAILED")
      expect(bodyTimeout.payment_url).toBeUndefined()
      expect(await admissions.activeForCart(cart.id)).toBeUndefined()
    } finally {
      timeoutSpy.mockRestore()
    }

    // 2. Response missing usable trx -> 502 SEP_PAYMENT_ISSUANCE_FAILED, deliberate new submission succeeds
    const invalidSpy = jest.spyOn(admissions, "createSepGatewayFixtures")
      .mockRejectedValueOnce(new SepGatewayError("unknown", 200, "invalid_response"))
    try {
      const resInvalid = await post(path, { quote_revision: quote1 }, customer.token)
      expect(resInvalid.status).toBe(502)
      expect(await resInvalid.json()).toMatchObject({ code: "SEP_PAYMENT_ISSUANCE_FAILED" })
      expect(await admissions.activeForCart(cart.id)).toBeUndefined()
    } finally {
      invalidSpy.mockRestore()
    }

    // 3. Quote conflict -> 409 CartQuoteConflictResponse with refreshed cart & quote_revision -> resubmit succeeds
    const loadedCart = await loadSepCart(app.container, cart.id)
    await app.container.resolve(Modules.CART).updateLineItems(loadedCart!.items![0].id, { unit_price: amount + 10_000 })
    const resQuote = await post(path, { quote_revision: quote1 }, customer.token)
    expect(resQuote.status).toBe(409)
    const quoteConflict = await resQuote.json()
    expect(quoteConflict).toMatchObject({
      code: "cart_price_changed",
      cart: expect.objectContaining({ id: cart.id, total: amount + 10_000 }),
      current_total: amount + 10_000,
      quote_revision: expect.any(String),
    })

    const resReady = await post(path, { quote_revision: quoteConflict.quote_revision }, customer.token)
    expect(resReady.status).toBe(200)
    const readyBody = await resReady.json()
    expect(readyBody.status).toBe("ready")
    expect(readyBody.payment_url).toBeTruthy()

    // 4. Lost Store response / open attempt replay -> 409 SEP_PAYMENT_ATTEMPT_BLOCKED with original attempt_id, no second link
    const resBlocked = await post(path, { quote_revision: quoteConflict.quote_revision }, customer.token)
    expect(resBlocked.status).toBe(409)
    const blockedBody = await resBlocked.json()
    expect(blockedBody).toMatchObject({
      code: "SEP_PAYMENT_ATTEMPT_BLOCKED",
      attempt_id: readyBody.result_id,
      retry_wait_seconds: expect.any(Number),
    })
    expect(await admissions.listSepGatewayFixtures({ attempt_id: readyBody.result_id })).toHaveLength(1)
  })

  it("maps 100/101 closure, -3/-7/102 negative outcomes, financial conflicts, and Admin recheck/Mark as unpaid eligibility (ORDER-12/13)", async () => {
    const admissions = checkoutAdmissions(app.container)
    const actor = await app.container.resolve(Modules.USER).createUsers({ email: `order13-${randomUUID()}@example.test` })
    const adminToken = generateJwtToken(
      { actor_id: actor.id, actor_type: "user", auth_identity_id: "fixture", app_metadata: { roles: ["role_super_admin"] } },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
    const oldGrant = process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS
    process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS = actor.id

    try {
      // 1. -3 -> canceled, -7 -> failed with Verify-expiry message, 102 -> standard unpaid preserving state 102, each allows replacement
      for (const [state, expectedResultStatus, msgPart] of [
        [-3, "canceled", "لغو"],
        [-7, "failed", "منقضی"],
        [102, "failed", "ناموفق"],
      ] as const) {
        const customer = await customerFixture()
        const cart = await cartFixture(customer)
        const q = await refreshQuote(cart.id, customer.token)
        const { result_id: id } = await (await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision: q }, customer.token)).json()
        const attempt = await admissions.retrieveCheckoutAdmission(id)
        const trx = attempt.gateway_transaction_id!
        await reconcileSepPayment(app.container, id, attempt.next_check_at!, {
          inquire: async () => ({ trx, amount, terminal: null, status: 0, state }),
          verify: jest.fn(),
        })
        const closed = await admissions.retrieveCheckoutAdmission(id)
        expect(closed).toMatchObject({ active: false, status: "released", gateway_evidence: { state } })
        const resultRes = await fetch(`${app.baseUrl}/store/payment/results/${id}`, {
          headers: { "x-publishable-api-key": publishableKey, Authorization: `Bearer ${customer.token}` },
        })
        expect(await resultRes.json()).toMatchObject({ status: expectedResultStatus, message: expect.stringContaining(msgPart) })
        // Replacement succeeds on same cart
        const q2 = await refreshQuote(cart.id, customer.token)
        const replacement = await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision: q2 }, customer.token)
        expect(replacement.status).toBe(200)
        expect((await replacement.json()).result_id).not.toBe(id)
      }

      // 2. Matched 100/101 completes once with preserved claim; replay creates no duplicate order/capture
      const cPaid = await customerFixture()
      const cartPaid = await cartFixture(cPaid)
      const qPaid = await refreshQuote(cartPaid.id, cPaid.token)
      const { result_id: paidId } = await (await post(`/store/carts/${cartPaid.id}/sep-payment`, { quote_revision: qPaid }, cPaid.token)).json()
      const paidAttempt = await admissions.retrieveCheckoutAdmission(paidId)
      const paidTrx = paidAttempt.gateway_transaction_id!
      await reconcileSepPayment(app.container, paidId, paidAttempt.next_check_at!, {
        inquire: async () => ({ trx: paidTrx, amount, terminal: null, status: 1, state: 101 }),
        verify: jest.fn(),
      })
      expect(await admissions.retrieveCheckoutAdmission(paidId)).toMatchObject({
        status: "applied",
        active: false,
        order_id: expect.any(String),
      })
      expect((await admissions.findSepTransactionClaim("fixture", paidTrx))?.attempt_id).toBe(paidId)
      expect(await ordersFor(cartPaid.id)).toHaveLength(1)

      // 3. Admin Recheck makes Inquiry only (no Verify, keeps 99 in review) & Mark as unpaid eligibility disabled when closed
      const cRev = await customerFixture()
      const cartRev = await cartFixture(cRev)
      const qRev = await refreshQuote(cartRev.id, cRev.token)
      const { result_id: revId } = await (await post(`/store/carts/${cartRev.id}/sep-payment`, { quote_revision: qRev }, cRev.token)).json()
      const revAttempt = await admissions.retrieveCheckoutAdmission(revId)
      const revTrx = revAttempt.gateway_transaction_id!
      await admissions.updateSepGatewayFixtures({ id: revTrx, paid_at: new Date() })
      await admissions.updateCheckoutAdmissions({ id: revId, status: "review", next_check_at: null })

      const verifySpy = jest.spyOn(admissions, "updateSepGatewayFixtures")
      const recheckRes = await post(`/admin/sep-attempts/${revId}/original-resolution`, { action: "recheck" }, adminToken)
      expect(recheckRes.status).toBe(200)
      expect(await recheckRes.json()).toMatchObject({ outcome: "response", state: 99 })
      expect(verifySpy).not.toHaveBeenCalled()
      verifySpy.mockRestore()
      expect(await admissions.retrieveCheckoutAdmission(revId)).toMatchObject({ status: "review", active: true })

      const elig99 = await fetch(`${app.baseUrl}/admin/sep-attempts/${revId}/original-resolution`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      expect(await elig99.json()).toMatchObject({
        is_open_review: true,
        can_recheck: true,
        can_mark_unpaid: false,
        eligible_evidence_call_id: null,
      })

      // Close attempt and verify recheck can stay available while can_mark_unpaid remains false
      await admissions.updateCheckoutAdmissions({ id: revId, status: "released", active: false })
      const eligClosed = await fetch(`${app.baseUrl}/admin/sep-attempts/${revId}/original-resolution`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      expect(await eligClosed.json()).toMatchObject({
        is_open_review: false,
        can_recheck: true,
        can_mark_unpaid: false,
        eligible_evidence_call_id: null,
      })
    } finally {
      if (oldGrant === undefined) delete process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS
      else process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS = oldGrant
    }
  })

  it("enforces checkout callback ownership claim (404 on missing/cross-flow), concurrent replay, altered query fields, and job overlap (ORDER-14)", async () => {
    const admissions = checkoutAdmissions(app.container)
    const customer = await customerFixture()
    const cart = await cartFixture(customer)
    const q = await refreshQuote(cart.id, customer.token)
    const { result_id: id } = await (await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision: q }, customer.token)).json()
    const attempt = await admissions.retrieveCheckoutAdmission(id)
    const trx = attempt.gateway_transaction_id!

    // 1. Missing claim returns 404 before recording or dispatching
    const noClaimRes = await fetch(`${app.baseUrl}/payment/gateways/sep/callback?trx=sepfx_MISSINGCLAIM`, { redirect: "manual" })
    expect(noClaimRes.status).toBe(404)

    // 2. Cross-flow wallet_top_up claim on checkout callback returns 404
    const walletTrx = `sepfx_WTU${randomUUID().replace(/-/g, "").slice(0, 8)}`
    await admissions.claimSepTransaction({
      namespace: "fixture",
      gateway_transaction_id: walletTrx,
      purpose: "wallet_top_up",
      attempt_id: `wtu_${randomUUID()}`,
    })
    const crossFlowRes = await fetch(`${app.baseUrl}/payment/gateways/sep/callback?trx=${walletTrx}`, { redirect: "manual" })
    expect(crossFlowRes.status).toBe(404)

    // 3. Race concurrent callbacks (with altered query fields) + scheduled job + duplicate event delivery
    await admissions.updateSepGatewayFixtures({ id: trx, paid_at: new Date(), verified_at: new Date() })
    const eventBus = app.container.resolve(Modules.EVENT_BUS)
    const emitSpy = jest.spyOn(eventBus, "emit")
    const cbUrl1 = `${app.baseUrl}/payment/gateways/sep/callback?trx=${trx}&status=0&state_code=-3&extra=tampered`
    const cbUrl2 = `${app.baseUrl}/payment/gateways/sep/callback?trx=${trx}&amount=1`
    const results = await Promise.all([
      fetch(cbUrl1, { redirect: "manual" }),
      fetch(cbUrl2, { redirect: "manual" }),
      reconcileFixtureSep(app.container, id, new Date(Date.now() + 1_000)),
    ])
    expect([results[0].status, results[1].status]).toEqual([302, 302])
    const callbackEvents = emitSpy.mock.calls.filter(([e]) => !Array.isArray(e) && e.name === "sep.checkout.callback-received")
    expect(callbackEvents).toHaveLength(1)
    emitSpy.mockRestore()

    // Wait for completion and verify at most 1 order, 1 capture, no second slot or link
    for (let i = 0; i < 40; i++) {
      const current = await admissions.retrieveCheckoutAdmission(id)
      if (current.status === "applied") break
      await wait(50)
    }
    const applied = await admissions.retrieveCheckoutAdmission(id)
    expect(applied).toMatchObject({ status: "applied", active: false, inquiry_slots_completed: 1 })
    expect(await ordersFor(cart.id)).toHaveLength(1)
    expect(await admissions.listSepGatewayFixtures({ attempt_id: id })).toHaveLength(1)

    // Duplicate event signal and post-completion sequential replay cannot reopen or add slots
    expect(await signalSep(app.container, trx, true, new Date())).toMatchObject({ id, dispatch: false })
    const afterCb = await fetch(cbUrl1, { redirect: "manual" })
    expect(afterCb.status).toBe(302)
    expect(await admissions.retrieveCheckoutAdmission(id)).toMatchObject({ status: "applied", inquiry_slots_completed: 1 })
  })

  it("enforces the callback-based 30-minute Verify window, suppression-to-Inquiry, missing callback review, replay immutability, and exact call order (ORDER-7)", async () => {
    const admissions = checkoutAdmissions(app.container)
    const createAttempt = async () => {
      const customer = await customerFixture()
      const cart = await cartFixture(customer)
      const q = await refreshQuote(cart.id, customer.token)
      const { result_id: id } = await (await post(`/store/carts/${cart.id}/sep-payment`, { quote_revision: q }, customer.token)).json()
      const attempt = await admissions.retrieveCheckoutAdmission(id)
      return { customer, cart, attempt, id, trx: attempt.gateway_transaction_id! }
    }

    // 1. Before callback + 30m (-1ms) without paid_at -> Inquiry -> Verify in one slot -> applied (1 order, 1 capture)
    const beforeCase = await createAttempt()
    const cb1 = new Date(beforeCase.attempt.link_issued_at!.getTime() + 30_000)
    await admissions.updateCheckoutAdmissions({ id: beforeCase.id, callback_received_at: cb1, next_check_at: cb1 })
    const calls1: string[] = []
    const tBefore = new Date(cb1.getTime() + 30 * 60_000 - 1)
    await admissions.updateCheckoutAdmissions({ id: beforeCase.id, next_check_at: tBefore })
    await reconcileSepPayment(app.container, beforeCase.id, tBefore, {
      inquire: async () => {
        calls1.push(`inquire:${beforeCase.trx}`)
        return { trx: beforeCase.trx, amount, terminal: null, status: 0, state: 99 }
      },
      verify: async (trx) => {
        calls1.push(`verify:${trx}`)
        return { trx, amount, terminal: null, status: 1, state: 100 }
      },
    }, () => tBefore)
    expect(calls1).toEqual([`inquire:${beforeCase.trx}`, `verify:${beforeCase.trx}`])
    const appliedBefore = await admissions.retrieveCheckoutAdmission(beforeCase.id)
    expect(appliedBefore).toMatchObject({ status: "applied", active: false, inquiry_slots_completed: 1 })
    expect(await ordersFor(beforeCase.cart.id)).toHaveLength(1)
    const beforePayment = await app.container.resolve(Modules.PAYMENT).retrievePayment(appliedBefore.payment_id!, { relations: ["captures"] })
    expect(beforePayment.captures).toHaveLength(1)

    // 2. Duplicate callbacks (sequential + concurrent) do NOT reset callback_received_at or extend 30m deadline;
    //    at exactly cb + 30m and after cb + 30m, Verify is suppressed and post-deadline -7 / 100 outcomes apply.
    for (const [offsetMs, postState] of [[0, -7], [1, 100]] as const) {
      const caseRow = await createAttempt()
      const firstCbAt = new Date(caseRow.attempt.link_issued_at!.getTime() + 20_000)
      await signalSep(app.container, caseRow.trx, true, firstCbAt)
      // Replay callbacks sequentially & concurrently 10m later via HTTP route
      const cbPath = `${app.baseUrl}/payment/gateways/sep/callback?trx=${caseRow.trx}`
      const replays = await Promise.all([
        fetch(cbPath, { redirect: "manual" }),
        fetch(cbPath, { redirect: "manual" }),
      ])
      expect(replays.map((r) => r.status)).toEqual([302, 302])
      expect((await admissions.retrieveCheckoutAdmission(caseRow.id)).callback_received_at).toEqual(firstCbAt)

      const boundaryNow = new Date(firstCbAt.getTime() + 30 * 60_000 + offsetMs)
      await admissions.updateCheckoutAdmissions({ id: caseRow.id, next_check_at: boundaryNow })
      const seq: string[] = []
      const adapter = {
        inquire: jest.fn(async () => {
          seq.push(`inquire:${caseRow.trx}`)
          if (seq.length === 1) return { trx: caseRow.trx, amount, terminal: null, status: 0, state: 99 }
          return postState === -7
            ? { trx: caseRow.trx, amount, terminal: null, status: 0, state: -7 }
            : { trx: caseRow.trx, amount, terminal: null, status: 1, state: 100 }
        }),
        verify: jest.fn(async (trx: string) => {
          seq.push(`verify:${trx}`)
          return { trx, amount, terminal: null, status: 1, state: 100 }
        }),
      }
      await reconcileSepPayment(app.container, caseRow.id, boundaryNow, adapter, () => boundaryNow)
      expect(seq).toEqual([`inquire:${caseRow.trx}`])
      expect(adapter.verify).not.toHaveBeenCalled()
      const mid = await admissions.retrieveCheckoutAdmission(caseRow.id)
      expect(mid).toMatchObject({
        status: "reserved",
        active: true,
        inquiry_slots_completed: 1,
        next_check_at: new Date(boundaryNow.getTime() + 15_000),
      })
      expect(await ordersFor(caseRow.cart.id)).toHaveLength(0)

      await reconcileSepPayment(app.container, caseRow.id, mid.next_check_at!, adapter, () => mid.next_check_at!)
      expect(seq).toEqual([`inquire:${caseRow.trx}`, `inquire:${caseRow.trx}`])
      expect(adapter.verify).not.toHaveBeenCalled()
      const done = await admissions.retrieveCheckoutAdmission(caseRow.id)
      if (postState === -7) {
        expect(done).toMatchObject({ status: "released", active: false, inquiry_slots_completed: 2 })
        expect(await ordersFor(caseRow.cart.id)).toHaveLength(0)
      } else {
        expect(done).toMatchObject({ status: "applied", active: false, inquiry_slots_completed: 2 })
        expect(await ordersFor(caseRow.cart.id)).toHaveLength(1)
        const p = await app.container.resolve(Modules.PAYMENT).retrievePayment(done.payment_id!, { relations: ["captures"] })
        expect(p.captures).toHaveLength(1)
      }
    }

    // 3. Missing callback_received_at: state 99 goes to review without Verify; conclusive 100/101 and -7 still apply
    const missingCb99 = await createAttempt()
    const verifyMissingSpy = jest.fn()
    await reconcileSepPayment(app.container, missingCb99.id, missingCb99.attempt.next_check_at!, {
      inquire: async () => ({ trx: missingCb99.trx, amount, terminal: null, status: 0, state: 99, paid_at: new Date() }),
      verify: verifyMissingSpy,
    })
    expect(verifyMissingSpy).not.toHaveBeenCalled()
    expect(await admissions.retrieveCheckoutAdmission(missingCb99.id)).toMatchObject({
      status: "review", active: true, callback_received_at: null, next_check_at: null,
    })
    expect(await ordersFor(missingCb99.cart.id)).toHaveLength(0)

    const missingCbPaid = await createAttempt()
    await reconcileSepPayment(app.container, missingCbPaid.id, missingCbPaid.attempt.next_check_at!, {
      inquire: async () => ({ trx: missingCbPaid.trx, amount, terminal: null, status: 1, state: 101 }),
      verify: verifyMissingSpy,
    })
    expect(verifyMissingSpy).not.toHaveBeenCalled()
    expect(await admissions.retrieveCheckoutAdmission(missingCbPaid.id)).toMatchObject({ status: "applied", active: false })
    expect(await ordersFor(missingCbPaid.cart.id)).toHaveLength(1)

    const missingCbExpired = await createAttempt()
    await reconcileSepPayment(app.container, missingCbExpired.id, missingCbExpired.attempt.next_check_at!, {
      inquire: async () => ({ trx: missingCbExpired.trx, amount, terminal: null, status: 0, state: -7 }),
      verify: verifyMissingSpy,
    })
    expect(verifyMissingSpy).not.toHaveBeenCalled()
    expect(await admissions.retrieveCheckoutAdmission(missingCbExpired.id)).toMatchObject({ status: "released", active: false })
    expect(await ordersFor(missingCbExpired.cart.id)).toHaveLength(0)

    // 4. Deadline crossed BETWEEN Inquiry returning 99 and Verify dispatch:
    //    (a) Remaining slot budget (slot 1): suppresses Verify, no immediate Inquiry, preserves backoff, next Inquiry (-7 & 101)
    const crossRem = await createAttempt()
    const cbRem = new Date(crossRem.attempt.link_issued_at!.getTime() + 10_000)
    const boundaryRem = new Date(cbRem.getTime() + 30 * 60_000)
    await admissions.updateCheckoutAdmissions({
      id: crossRem.id,
      callback_received_at: cbRem,
      next_check_at: new Date(boundaryRem.getTime() - 1),
      reconciliation_state: { backoff_until: new Date(boundaryRem.getTime() + 25_000).toISOString() },
    })
    let tickRem = 0
    const remClock = () => {
      tickRem += 1
      return tickRem <= 2 ? new Date(boundaryRem.getTime() - 1) : boundaryRem
    }
    const remSeq: string[] = []
    const remAdapter = {
      inquire: jest.fn(async () => {
        remSeq.push(`inquire:${crossRem.trx}`)
        if (remSeq.length === 1) return { trx: crossRem.trx, amount, terminal: null, status: 0, state: 99 }
        return { trx: crossRem.trx, amount, terminal: null, status: 1, state: 101 }
      }),
      verify: jest.fn(async (trx: string) => {
        remSeq.push(`verify:${trx}`)
        return { trx, amount, terminal: null, status: 1, state: 100 }
      }),
    }
    await reconcileSepPayment(app.container, crossRem.id, new Date(boundaryRem.getTime() - 1), remAdapter, remClock)
    expect(remSeq).toEqual([`inquire:${crossRem.trx}`])
    expect(remAdapter.verify).not.toHaveBeenCalled()
    const afterCrossRem = await admissions.retrieveCheckoutAdmission(crossRem.id)
    expect(afterCrossRem).toMatchObject({
      status: "reserved",
      active: true,
      inquiry_slots_completed: 1,
      next_check_at: new Date(boundaryRem.getTime() + 25_000),
    })
    await reconcileSepPayment(app.container, crossRem.id, afterCrossRem.next_check_at!, remAdapter, () => afterCrossRem.next_check_at!)
    expect(remSeq).toEqual([`inquire:${crossRem.trx}`, `inquire:${crossRem.trx}`])
    expect(remAdapter.verify).not.toHaveBeenCalled()
    expect(await admissions.retrieveCheckoutAdmission(crossRem.id)).toMatchObject({ status: "applied", inquiry_slots_completed: 2 })
    expect(await ordersFor(crossRem.cart.id)).toHaveLength(1)

    //    (b) Exhausted slot budget (slot 3): suppresses Verify, no immediate Inquiry, routes to review with hold retained
    const crossExh = await createAttempt()
    const cbExh = new Date(crossExh.attempt.link_issued_at!.getTime() + 10_000)
    const boundaryExh = new Date(cbExh.getTime() + 30 * 60_000)
    await admissions.updateCheckoutAdmissions({
      id: crossExh.id,
      callback_received_at: cbExh,
      inquiry_slots_completed: 2,
      next_check_at: new Date(boundaryExh.getTime() - 1),
    })
    let tickExh = 0
    const exhClock = () => {
      tickExh += 1
      return tickExh <= 2 ? new Date(boundaryExh.getTime() - 1) : boundaryExh
    }
    const exhAdapter = {
      inquire: jest.fn(async () => ({ trx: crossExh.trx, amount, terminal: null, status: 0, state: 99 })),
      verify: jest.fn(),
    }
    await reconcileSepPayment(app.container, crossExh.id, new Date(boundaryExh.getTime() - 1), exhAdapter, exhClock)
    expect(exhAdapter.inquire).toHaveBeenCalledTimes(1)
    expect(exhAdapter.verify).not.toHaveBeenCalled()
    expect(await admissions.retrieveCheckoutAdmission(crossExh.id)).toMatchObject({
      status: "review",
      active: true,
      inquiry_slots_completed: 3,
      next_check_at: null,
    })
    expect(await ordersFor(crossExh.cart.id)).toHaveLength(0)

    // 5. Ambiguous Verify (connection loss) inside window -> next slot at +15s re-inquires same trx -> repeat 99 triggers Verify
    const ambigCase = await createAttempt()
    const cbAmbig = new Date(ambigCase.attempt.link_issued_at!.getTime() + 15_000)
    await admissions.updateCheckoutAdmissions({ id: ambigCase.id, callback_received_at: cbAmbig, next_check_at: cbAmbig })
    const ambigSeq: string[] = []
    const ambigAdapter = {
      inquire: jest.fn(async (row: { gateway_transaction_id: string | null }) => {
        ambigSeq.push(`inquire:${row.gateway_transaction_id}`)
        return { trx: ambigCase.trx, amount, terminal: null, status: 0, state: 99 }
      }),
      verify: jest.fn(async (trx: string) => {
        ambigSeq.push(`verify:${trx}`)
        if (ambigSeq.filter((s) => s.startsWith("verify:")).length === 1) {
          throw new SepGatewayError("unknown", undefined, "connection")
        }
        return { trx, amount, terminal: null, status: 1, state: 100 }
      }),
    }
    const tSlot1 = new Date(cbAmbig.getTime() + 60_000)
    await admissions.updateCheckoutAdmissions({ id: ambigCase.id, next_check_at: tSlot1 })
    await reconcileSepPayment(app.container, ambigCase.id, tSlot1, ambigAdapter, () => tSlot1)
    const afterSlot1 = await admissions.retrieveCheckoutAdmission(ambigCase.id)
    expect(afterSlot1.inquiry_slots_completed).toBe(1)
    expect(afterSlot1.next_check_at!.getTime() - tSlot1.getTime()).toBe(Math.max(15_000, ambigCase.attempt.link_expires_at!.getTime() + 60_000 - tSlot1.getTime()))
    await reconcileSepPayment(app.container, ambigCase.id, afterSlot1.next_check_at!, ambigAdapter, () => afterSlot1.next_check_at!)
    expect(ambigSeq).toEqual([
      `inquire:${ambigCase.trx}`,
      `verify:${ambigCase.trx}`,
      `inquire:${ambigCase.trx}`,
      `verify:${ambigCase.trx}`,
    ])
    expect(await admissions.retrieveCheckoutAdmission(ambigCase.id)).toMatchObject({ status: "applied", inquiry_slots_completed: 2 })
    expect(await ordersFor(ambigCase.cart.id)).toHaveLength(1)
  })

  it("maps trace_number through live Inquiry/Verify, preserves leading zeros and prior codes, and rejects mismatched evidence (ORDER-22)", async () => {
    const admissions = checkoutAdmissions(app.container)
    const liveConfig = {
      apiKey: "order22-test-key",
      terminal: "123456",
      returnUrl: "https://shop.example/api/commerce/payment/gateways/sep/callback",
    }

    const createLiveAttempt = async (opts?: { terminal?: string; trxSuffix?: string }) => {
      const customer = await customerFixture()
      const cart = await cartFixture(customer)
      const attempt = await startSep(cart.id, customer.id)
      await attachSepSession(attempt)
      const trx = `trx_o22_${opts?.trxSuffix ?? randomUUID().replace(/-/g, "").slice(0, 12)}`
      const link = `https://api.jibimo.com/v2/ipg/redirect/${trx}`
      const issuedAt = new Date(Date.now() - 30_000)
      const timing = sepIssuanceTiming(issuedAt)
      const callbackAt = new Date(issuedAt.getTime() + 5_000)
      const storeTrackingCode = `ORD22-${randomUUID().slice(0, 8)}`
      await admissions.claimSepTransaction({
        namespace: "live",
        gateway_transaction_id: trx,
        purpose: "checkout",
        attempt_id: attempt.id,
        payable_link: link,
      })
      const updated = await admissions.updateCheckoutAdmissions({
        id: attempt.id,
        ...timing,
        gateway_transaction_id: trx,
        gateway_link: link,
        gateway_expected_terminal: opts?.terminal ?? liveConfig.terminal,
        store_tracking_code: storeTrackingCode,
        callback_received_at: callbackAt,
        next_check_at: callbackAt,
      })
      return { customer, cart, attempt: updated, trx, storeTrackingCode }
    }

    // 1. Inquiry 99 -> Verify 100 with trace_number="00123456", distinct tracking_id & rrn
    const case100 = await createLiveAttempt()
    const rrn100 = "987654321012"
    const seq100: string[] = []
    const transport100 = jest.fn(async (url: string) => {
      seq100.push(url)
      if (url.endsWith(`/v2/ipg/trx/${case100.trx}`)) {
        return Response.json({
          tracking_id: case100.trx,
          rrn: rrn100,
          status: 0,
          state_code: 99,
          amount,
          terminal_code: liveConfig.terminal,
        })
      }
      return Response.json({
        tracking_id: case100.trx,
        rrn: rrn100,
        trace_number: "00123456",
        status: 1,
        state_code: 100,
        amount,
        terminal_code: liveConfig.terminal,
      })
    })
    const adapter100 = createLiveCheckoutSepAdapter(jibimoClient(liveConfig, transport100))
    await reconcileSepPayment(app.container, case100.attempt.id, case100.attempt.next_check_at!, adapter100)
    expect(seq100).toEqual([
      `https://api.jibimo.com/v2/ipg/trx/${case100.trx}`,
      "https://api.jibimo.com/v2/ipg/verify",
    ])
    const applied100 = await admissions.retrieveCheckoutAdmission(case100.attempt.id)
    expect(applied100).toMatchObject({
      status: "applied",
      active: false,
      bank_tracking_code: "00123456",
      store_tracking_code: case100.storeTrackingCode,
      gateway_transaction_id: case100.trx,
    })
    expect(await ordersFor(case100.cart.id)).toHaveLength(1)

    const resultRes = await fetch(`${app.baseUrl}/store/payment/results/${case100.attempt.id}`, {
      headers: { "x-publishable-api-key": publishableKey, Authorization: `Bearer ${case100.customer.token}` },
    })
    expect(resultRes.status).toBe(200)
    const resultJson = await resultRes.json()
    expect(resultJson).toMatchObject({
      success: true,
      status: "success",
      tracking_id: case100.storeTrackingCode,
      bank_tracking_id: "00123456",
      payment: {
        provider: "sep",
        tracking_id: case100.storeTrackingCode,
        order_id: applied100.order_id,
      },
    })
    expect(resultJson.bank_tracking_id).not.toBe(case100.storeTrackingCode)
    expect(resultJson.bank_tracking_id).not.toBe(case100.trx)
    expect(resultJson.bank_tracking_id).not.toBe(rrn100)

    // Replay reconciliation and follow-up omitting trace_number preserve confirmed code and create no duplicate order
    await reconcileSepPayment(app.container, case100.attempt.id, new Date(), adapter100)
    expect(await ordersFor(case100.cart.id)).toHaveLength(1)
    const omitFollowUpGateway = jibimoClient(liveConfig, async () => Response.json({
      tracking_id: case100.trx,
      status: 1,
      state_code: 100,
      amount,
      terminal_code: liveConfig.terminal,
    }))
    await reconcileSepFollowUp(
      app.container,
      case100.attempt.id,
      applied100.follow_up_due_at!,
      (trx) => omitFollowUpGateway.inquire(trx),
    )
    expect((await admissions.retrieveCheckoutAdmission(case100.attempt.id)).bank_tracking_code).toBe("00123456")

    // 2. Direct Inquiry state 101 with trace_number="00987654"
    const case101 = await createLiveAttempt()
    const transport101 = jest.fn(async () => Response.json({
      tracking_id: case101.trx,
      rrn: "112233445566",
      trace_number: "00987654",
      status: 1,
      state_code: 101,
      amount,
      terminal_code: liveConfig.terminal,
    }))
    await reconcileSepPayment(
      app.container,
      case101.attempt.id,
      case101.attempt.next_check_at!,
      createLiveCheckoutSepAdapter(jibimoClient(liveConfig, transport101)),
    )
    expect(transport101).toHaveBeenCalledTimes(1)
    expect(await admissions.retrieveCheckoutAdmission(case101.attempt.id)).toMatchObject({
      status: "applied",
      bank_tracking_code: "00987654",
    })
    expect(await ordersFor(case101.cart.id)).toHaveLength(1)

    // 3. Admin recovery approve: (a) fills when previously null, (b) preserves confirmed code when later evidence omits it
    const reviewFill = await createLiveAttempt()
    const reviewCall = await admissions.startSepGatewayCall({
      attempt_id: reviewFill.attempt.id,
      operation: "inquire",
      requested_at: new Date(),
    })
    await admissions.finishSepGatewayCall(
      reviewCall.id,
      {
        trx: reviewFill.trx,
        amount,
        status: 1,
        state: 100,
        terminal: liveConfig.terminal,
        bank_tracking_code: "00554433",
        outcome: "response",
        http_status: 200,
        source: "operator",
      },
      new Date(),
      { status: "review", next_check_at: null },
    )
    await resolveOriginalCheckoutSep(app.container, reviewFill.attempt.id, "adm_order22", {
      action: "approve",
      decision_id: randomUUID(),
      evidence_call_id: reviewCall.id,
      reason: "Confirmed paid by inquiry",
    })
    expect(await admissions.retrieveCheckoutAdmission(reviewFill.attempt.id)).toMatchObject({
      status: "applied",
      bank_tracking_code: "00554433",
    })
    expect(await ordersFor(reviewFill.cart.id)).toHaveLength(1)

    const reviewPreserve = await createLiveAttempt()
    const preserveCall = await admissions.startSepGatewayCall({
      attempt_id: reviewPreserve.attempt.id,
      operation: "inquire",
      requested_at: new Date(),
    })
    await admissions.finishSepGatewayCall(
      preserveCall.id,
      {
        trx: reviewPreserve.trx,
        amount,
        status: 1,
        state: 100,
        terminal: liveConfig.terminal,
        bank_tracking_code: null,
        outcome: "response",
        http_status: 200,
        source: "operator",
      },
      new Date(),
      { status: "review", next_check_at: null, bank_tracking_code: "00123456" },
    )
    await resolveOriginalCheckoutSep(app.container, reviewPreserve.attempt.id, "adm_order22", {
      action: "approve",
      decision_id: randomUUID(),
      evidence_call_id: preserveCall.id,
      reason: "Approve preserving previously confirmed code",
    })
    expect(await admissions.retrieveCheckoutAdmission(reviewPreserve.attempt.id)).toMatchObject({
      status: "applied",
      bank_tracking_code: "00123456",
    })

    // 4. Mismatched evidence (wrong amount / wrong trx / wrong terminal) keeps bank_tracking_code null and escalates to review
    for (const mismatchPayload of [
      { tracking_id: "other_trx", amount, terminal_code: liveConfig.terminal },
      { tracking_id: "__SELF__", amount: amount + 1000, terminal_code: liveConfig.terminal },
      { tracking_id: "__SELF__", amount, terminal_code: "999999" },
    ]) {
      const mismatched = await createLiveAttempt()
      const payload = {
        ...mismatchPayload,
        tracking_id: mismatchPayload.tracking_id === "__SELF__" ? mismatched.trx : mismatchPayload.tracking_id,
        trace_number: "00777777",
        status: 1,
        state_code: 100,
      }
      await reconcileSepPayment(
        app.container,
        mismatched.attempt.id,
        mismatched.attempt.next_check_at!,
        createLiveCheckoutSepAdapter(jibimoClient(liveConfig, async () => Response.json(payload))),
      )
      expect(await admissions.retrieveCheckoutAdmission(mismatched.attempt.id)).toMatchObject({
        status: "review",
        bank_tracking_code: null,
      })
      expect(await ordersFor(mismatched.cart.id)).toHaveLength(0)
    }

    // 5. Missing trace_number on correlated 100 completes successfully with null bank_tracking_id
    const missingCode = await createLiveAttempt()
    await reconcileSepPayment(
      app.container,
      missingCode.attempt.id,
      missingCode.attempt.next_check_at!,
      createLiveCheckoutSepAdapter(jibimoClient(liveConfig, async () => Response.json({
        tracking_id: missingCode.trx,
        status: 1,
        state_code: 100,
        amount,
        terminal_code: liveConfig.terminal,
      }))),
    )
    expect(await admissions.retrieveCheckoutAdmission(missingCode.attempt.id)).toMatchObject({
      status: "applied",
      bank_tracking_code: null,
    })
    const missingRes = await fetch(`${app.baseUrl}/store/payment/results/${missingCode.attempt.id}`, {
      headers: { "x-publishable-api-key": publishableKey, Authorization: `Bearer ${missingCode.customer.token}` },
    })
    expect(missingRes.status).toBe(200)
    expect(await missingRes.json()).toMatchObject({
      success: true,
      status: "success",
      tracking_id: missingCode.storeTrackingCode,
      bank_tracking_id: null,
    })
  })

  browserTest("displays leading-zero trace_number and missing-code placeholder on checkout result before and after full reload in Chrome (ORDER-22)", async () => {
    const admissions = checkoutAdmissions(app.container)
    const owner = await customerFixture()
    const liveConfig = {
      apiKey: "order22-chrome-key",
      terminal: "123456",
      returnUrl: "https://shop.example/api/commerce/payment/gateways/sep/callback",
    }

    const settleLiveCart = async (traceNumber?: string) => {
      const cart = await cartFixture(owner)
      const attempt = await startSep(cart.id, owner.id)
      await attachSepSession(attempt)
      const trx = `trx_o22_chr_${randomUUID().replace(/-/g, "").slice(0, 10)}`
      const link = `https://api.jibimo.com/v2/ipg/redirect/${trx}`
      const issuedAt = new Date(Date.now() - 30_000)
      const timing = sepIssuanceTiming(issuedAt)
      const callbackAt = new Date(issuedAt.getTime() + 5_000)
      const storeTrackingCode = `ORD22-CHR-${randomUUID().slice(0, 8)}`
      await admissions.claimSepTransaction({
        namespace: "live",
        gateway_transaction_id: trx,
        purpose: "checkout",
        attempt_id: attempt.id,
        payable_link: link,
      })
      await admissions.updateCheckoutAdmissions({
        id: attempt.id,
        ...timing,
        gateway_transaction_id: trx,
        gateway_link: link,
        gateway_expected_terminal: liveConfig.terminal,
        store_tracking_code: storeTrackingCode,
        callback_received_at: callbackAt,
        next_check_at: callbackAt,
      })
      const rrn = `99${randomUUID().replace(/\D/g, "").slice(0, 10).padEnd(10, "1")}`
      await reconcileSepPayment(
        app.container,
        attempt.id,
        callbackAt,
        createLiveCheckoutSepAdapter(jibimoClient(liveConfig, async (url: string) => Response.json({
          tracking_id: trx,
          rrn,
          ...(traceNumber !== undefined && !url.includes("/v2/ipg/trx/") ? { trace_number: traceNumber } : {}),
          status: url.includes("/v2/ipg/trx/") ? 0 : 1,
          state_code: url.includes("/v2/ipg/trx/") ? 99 : 100,
          amount,
          terminal_code: liveConfig.terminal,
        }))),
      )
      return { cart, attemptId: attempt.id, storeTrackingCode, trx, rrn }
    }

    const withCode = await settleLiveCart("00123456")
    const withoutCode = await settleLiveCart(undefined)
    expect(await ordersFor(withCode.cart.id)).toHaveLength(1)
    expect(await ordersFor(withoutCode.cart.id)).toHaveLength(1)

    const probe = createServer()
    await new Promise<void>((resolve, reject) => {
      probe.once("error", reject)
      probe.listen(0, "127.0.0.1", resolve)
    })
    const address = probe.address()
    if (!address || typeof address === "string") throw new Error("No Storefront fixture port")
    await new Promise<void>((resolve) => probe.close(() => resolve()))
    const origin = `http://127.0.0.1:${address.port}`
    const storefront = spawn("pnpm", ["--dir", "../storefront", "exec", "next", "dev", "-p", String(address.port), "-H", "127.0.0.1"], {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        NODE_ENV: "development",
        MEDUSA_INTERNAL_URL: app.baseUrl,
        STRAPI_INTERNAL_URL: app.baseUrl,
        STRAPI_API_TOKEN: "",
        NEXT_PUBLIC_BASE_URL: origin,
        NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: publishableKey,
      },
    })

    try {
      for (let attempt = 0; ; attempt++) {
        if (storefront.exitCode !== null || attempt > 60) throw new Error("Fixture Storefront did not start")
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
        const page = await context.newPage()
        await context.addCookies([
          { name: "_medusa_jwt", value: owner.token, url: origin },
          { name: "_medusa_cart_id", value: withCode.cart.id, url: origin },
        ])

        const assertWithCode = async () => {
          await page.getByRole("heading", { name: "پرداخت با موفقیت انجام شد" }).waitFor({ timeout: 20_000 })
          await page.getByText("کد پیگیری بانکی", { exact: true }).waitFor()
          await page.getByText("00123456", { exact: true }).waitFor()
          await page.getByText(withCode.storeTrackingCode, { exact: true }).waitFor()
          const mainText = await page.locator('main[dir="rtl"]').innerText()
          expect(mainText).toContain("00123456")
          expect(mainText).toContain(withCode.storeTrackingCode)
          expect(mainText).not.toContain(withCode.trx)
          expect(mainText).not.toContain(withCode.rrn)
        }

        await page.goto(`${origin}/payment-result?result_id=${encodeURIComponent(withCode.attemptId)}`, {
          waitUntil: "domcontentloaded",
        })
        await assertWithCode()
        await page.reload({ waitUntil: "domcontentloaded" })
        await assertWithCode()
        expect(await ordersFor(withCode.cart.id)).toHaveLength(1)

        const assertMissingCode = async () => {
          await page.getByRole("heading", { name: "پرداخت با موفقیت انجام شد" }).waitFor({ timeout: 20_000 })
          await page.getByText("کد پیگیری بانکی", { exact: true }).waitFor()
          await page.getByText("هنوز دریافت نشده", { exact: true }).waitFor()
          await page.getByText(withoutCode.storeTrackingCode, { exact: true }).waitFor()
        }

        await page.goto(`${origin}/payment-result?result_id=${encodeURIComponent(withoutCode.attemptId)}`, {
          waitUntil: "domcontentloaded",
        })
        await assertMissingCode()
        await page.reload({ waitUntil: "domcontentloaded" })
        await assertMissingCode()
        expect(await ordersFor(withoutCode.cart.id)).toHaveLength(1)
      } finally {
        await browser.close()
      }
    } finally {
      if (storefront.pid) {
        try {
          process.kill(-storefront.pid, "SIGTERM")
        } catch {
          // Process already exited.
        }
        await promisify(execFile)("pkill", ["-P", String(storefront.pid)]).catch(() => undefined)
      }
    }
  }, 120_000)
})
