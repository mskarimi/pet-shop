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

import { ORDER_CANCELLATION_MODULE } from "../../src/modules/order-cancellation"
import type OrderCancellationService from "../../src/modules/order-cancellation/service"
import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import { SepGatewayError } from "../../src/modules/payment-sep/jibimo-client"
import SepPaymentProvider from "../../src/modules/payment-sep/provider"
import { SepTerminalDeferredError } from "../../src/modules/payment-sep/terminal-limiter"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { resolveOriginalCheckoutSep } from "../../src/workflows/cart/resolve-original-sep"
import { completeCartWithStoreCreditWorkflow } from "../../src/workflows/cart/complete-cart-with-store-credit"
import { reconcileSepFollowUp } from "../../src/workflows/order/reconcile-sep-follow-up"
import {
  isSepFollowUpTerminalUnpaid,
  isTwoCheckFollowUpState,
  readSepFollowUpState,
} from "../../src/workflows/order/sep-follow-up-state"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(180_000)
const AMOUNT = 50_000

describe("SEP two-check shipment schedule and outcome matrix (ORDER-21, ORDER-23, ORDER-24)", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let publishableKey: string
  let regionId: string
  let salesChannelId: string
  let locationId: string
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
      { secret: "sep-test-jwt", expiresIn: "15m" },
    )
  }

  beforeAll(async () => {
    app = await startSepTestApp()
    const { container } = app
    const {
      result: [region],
    } = await createRegionsWorkflow(container).run({
      input: {
        regions: [{ name: `SEP TwoCheck ${randomUUID()}`, currency_code: "irr", payment_providers: [SEP_PROVIDER_ID] }],
      },
    })
    regionId = region.id
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({
      name: `SEP TwoCheck ${randomUUID()}`,
    })
    salesChannelId = channel.id
    const {
      result: [key],
    } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: "SEP TwoCheck fixture", type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token
    const {
      result: [location],
    } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `SEP TwoCheck loc ${randomUUID()}` }] },
    })
    locationId = location.id
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: location.id, add: [salesChannelId] },
    })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const {
      result: [profile],
    } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `SEP TwoCheck profile ${randomUUID()}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `SEP TwoCheck set ${randomUUID()}`,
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
    const {
      result: [zone],
    } = await createServiceZonesWorkflow(container).run({
      input: {
        data: [
          {
            name: `SEP TwoCheck zone ${randomUUID()}`,
            fulfillment_set_id: fulfillmentSet.id,
            geo_zones: [{ type: "country", country_code: "ir" }],
          },
        ],
      },
    })
    const {
      result: [shippingOption],
    } = await createShippingOptionsWorkflow(container).run({
      input: [
        {
          name: "Manual test shipping",
          price_type: "flat",
          service_zone_id: zone.id,
          shipping_profile_id: profile.id,
          provider_id: "manual_manual",
          type: { label: "Manual", description: "Manual", code: `manual-${randomUUID()}` },
          prices: [{ region_id: regionId, amount: 0 }],
          rules: [],
        },
      ],
    })
    freeShippingOptionId = shippingOption.id
    const actor = await container.resolve(Modules.USER).createUsers({ email: `sep-twocheck-admin-${randomUUID()}@example.test` })
    await link.create({
      [Modules.USER]: { user_id: actor.id },
      [Modules.RBAC]: { rbac_role_id: "role_super_admin" },
    })
    operatorId = actor.id
    adminToken = token(actor.id, "user")
  })

  afterAll(async () => {
    await app?.shutdown()
  })

  function request(path: string, auth?: string, body?: Record<string, unknown>) {
    return fetch(app.baseUrl + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": publishableKey,
        ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  }

  async function createVerifiedAppliedSep(options: { backdateMinutes?: number; requiresShipping?: boolean } = {}) {
    const { container } = app
    const email = `sep-tc-${randomUUID()}@example.test`
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
    const auth = token(customer.id, "customer")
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
      items: [
        {
          title: "SEP TwoCheck Item",
          quantity: 1,
          unit_price: AMOUNT,
          requires_shipping: options.requiresShipping ?? false,
        },
      ],
    })
    await cartService.addShippingMethods(cart.id, [
      { name: "Manual test shipping", shipping_option_id: freeShippingOptionId, amount: 0 },
    ])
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
    const baseTime = new Date(Date.now() - (options.backdateMinutes ?? 120) * 60_000)
    const verifyAt = new Date(baseTime.getTime() + 60_000)
    await admissions.updateSepGatewayFixtures({ id: fixture.id, paid_at: baseTime })
    await admissions.updateCheckoutAdmissions({ id, callback_received_at: baseTime, next_check_at: verifyAt })
    await reconcileFixtureSep(container, id, verifyAt)
    const callback = await fetch(app.baseUrl + payment.headers.get("location"), { redirect: "manual" })
    expect(callback.status).toBe(302)

    const attempt = await admissions.retrieveCheckoutAdmission(id)
    expect(attempt.status).toBe("applied")
    const order = await container.resolve(Modules.ORDER).retrieveOrder(attempt.order_id!, { relations: ["items"] })
    return {
      id,
      attempt,
      fixture,
      orderId: attempt.order_id!,
      itemId: order.items![0].id,
      paymentId: attempt.payment_id!,
      customer,
      auth,
      wallet,
      storeCredit,
      admissions,
    }
  }

  it("schedules two checkpoints at +30m and +60m from automatic verification and Admin recovery, preserving boundaries and +30m dispatch spacing", async () => {
    const ctx = await createVerifiedAppliedSep({ backdateMinutes: 240 })
    const verifiedAt = ctx.attempt.verified_at!
    const cp1Due = new Date(verifiedAt.getTime() + 30 * 60_000)
    const cp2Due = new Date(verifiedAt.getTime() + 60 * 60_000)
    expect(ctx.attempt.follow_up_due_at).toEqual(cp1Due)
    expect(ctx.attempt.next_check_at).toEqual(cp1Due)

    const state = readSepFollowUpState(ctx.attempt.follow_up_control)
    expect(isTwoCheckFollowUpState(state)).toBe(true)
    if (!isTwoCheckFollowUpState(state)) throw new Error("Expected two_check_30_60")
    expect(state.checkpoints[0].due_at).toBe(cp1Due.toISOString())
    expect(state.checkpoints[1].due_at).toBe(cp2Due.toISOString())

    const inquire = jest.fn(async (trx: string) => ({
      trx,
      amount: AMOUNT,
      status: 1,
      state: 100,
      terminal: null,
    }))

    // Before +30m boundary -> blocked
    await reconcileSepFollowUp(app.container, ctx.id, new Date(cp1Due.getTime() - 1), inquire)
    expect(inquire).toHaveBeenCalledTimes(0)

    // Delayed Check 1 at +45m -> Check 2 must wait until +75m (not +60m)
    const delayedCp1 = new Date(verifiedAt.getTime() + 45 * 60_000)
    await reconcileSepFollowUp(app.container, ctx.id, delayedCp1, inquire)
    expect(inquire).toHaveBeenCalledTimes(1)

    const afterCp1 = await ctx.admissions.retrieveCheckoutAdmission(ctx.id)
    expect(afterCp1.follow_up_passed_at).toBeNull()
    const expectedCp2At = new Date(delayedCp1.getTime() + 30 * 60_000)
    expect(afterCp1.next_check_at).toEqual(expectedCp2At)

    // At +60m and at +75m - 1ms -> still blocked
    await reconcileSepFollowUp(app.container, ctx.id, cp2Due, inquire)
    await reconcileSepFollowUp(app.container, ctx.id, new Date(expectedCp2At.getTime() - 1), inquire)
    expect(inquire).toHaveBeenCalledTimes(1)

    // Pending order within first 30m window reports follow_up_not_due with hold message
    const fresh = await createVerifiedAppliedSep({ backdateMinutes: 5 })
    const freshReadiness = await (await request(`/admin/orders/${fresh.orderId}/sep-shipment`, adminToken)).json()
    expect(freshReadiness).toMatchObject({
      eligible: false,
      reason: "follow_up_not_due",
      schedule: "two_check_30_60",
      payment_outcome: "paid",
    })
    expect(typeof freshReadiness.hold_message).toBe("string")
    expect(freshReadiness.hold_message.length).toBeGreaterThan(0)

    // Delayed Check 1 is overdue vs wall clock on backdated fixture, so readiness reports inquiry_pending while holding for Check 2
    const midReadiness = await (await request(`/admin/orders/${ctx.orderId}/sep-shipment`, adminToken)).json()
    expect(midReadiness).toMatchObject({
      eligible: false,
      reason: "inquiry_pending",
      schedule: "two_check_30_60",
      payment_outcome: "paid",
      next_check_at: expectedCp2At.toISOString(),
    })

    // At +75m -> Check 2 dispatches (returning 101) and permits shipment
    inquire.mockResolvedValueOnce({
      trx: ctx.fixture.id,
      amount: AMOUNT,
      status: 1,
      state: 101,
      terminal: null,
    })
    await reconcileSepFollowUp(app.container, ctx.id, expectedCp2At, inquire)
    expect(inquire).toHaveBeenCalledTimes(2)

    const finalAttempt = await ctx.admissions.retrieveCheckoutAdmission(ctx.id)
    expect(finalAttempt.follow_up_passed_at).toBeTruthy()
    expect(finalAttempt.next_check_at).toBeNull()

    const permitted = await (await request(`/admin/orders/${ctx.orderId}/sep-shipment`, adminToken)).json()
    expect(permitted).toMatchObject({
      eligible: true,
      reason: null,
      schedule: "two_check_30_60",
      basis: "inquiry",
      payment_outcome: "paid",
    })

    // Appears in worklist and fulfills cleanly
    const foundInWorklist: string[] = []
    let worklistCursor: string | null = null
    for (let pageIdx = 0; pageIdx < 20; pageIdx++) {
      const qs = worklistCursor ? `limit=50&cursor=${encodeURIComponent(worklistCursor)}` : "limit=50"
      const pageBody = await (await request(`/admin/sep-shipment-worklist?${qs}`, adminToken)).json()
      foundInWorklist.push(...(pageBody.order_ids ?? []))
      if (foundInWorklist.includes(ctx.orderId) || !pageBody.next_cursor) break
      worklistCursor = pageBody.next_cursor
    }
    expect(foundInWorklist).toContain(ctx.orderId)
    const fulfill = await request(`/admin/orders/${ctx.orderId}/fulfillments`, adminToken, {
      items: [{ id: ctx.itemId, quantity: 1 }],
      location_id: locationId,
      shipping_option_id: freeShippingOptionId,
    })
    expect(fulfill.status).toBe(200)

    // Admin recovery path also creates +30/+60 schedule on the original transaction
    const prevOperators = process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS
    process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS = operatorId
    try {
      const email = `sep-admin-rec-${randomUUID()}@example.test`
      const customer = await app.container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
      const auth = token(customer.id, "customer")
      const cartService = app.container.resolve(Modules.CART)
      const cart = await cartService.createCarts({
        customer_id: customer.id,
        email,
        region_id: regionId,
        sales_channel_id: salesChannelId,
        currency_code: "irr",
        shipping_address: { address_1: "Recovery address", country_code: "ir" },
        items: [{ title: "Recovery item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
      })
      await cartService.addShippingMethods(cart.id, [
        { name: "Manual test shipping", shipping_option_id: freeShippingOptionId, amount: 0 },
      ])
      const { quote_revision } = await (await request(`/store/carts/${cart.id}/refresh-pricing`, auth, {})).json()
      const { result_id: recId, payment_url: recLink } = await (
        await request(`/store/carts/${cart.id}/sep-payment`, auth, { quote_revision })
      ).json()
      await fetch(app.baseUrl + new URL(recLink).pathname, { method: "POST", redirect: "manual" })
      const [recFixture] = await ctx.admissions.listSepGatewayFixtures({ attempt_id: recId })
      await ctx.admissions.updateSepGatewayFixtures({ id: recFixture.id, verified_at: new Date() })
      await ctx.admissions.updateCheckoutAdmissions({ id: recId, status: "review", next_check_at: null })

      const recheck = await resolveOriginalCheckoutSep(app.container, recId, operatorId, {
        action: "recheck",
        decision_id: randomUUID(),
        reason: "Check original transaction",
      })
      await resolveOriginalCheckoutSep(app.container, recId, operatorId, {
        action: "approve",
        decision_id: randomUUID(),
        evidence_call_id: (recheck as { recheck: { evidence_call_id: string } }).recheck.evidence_call_id,
        reason: "Approve paid SEP attempt",
      })
      const recovered = await ctx.admissions.retrieveCheckoutAdmission(recId)
      expect(recovered.status).toBe("applied")
      const recState = readSepFollowUpState(recovered.follow_up_control)
      expect(isTwoCheckFollowUpState(recState)).toBe(true)
      expect(recovered.follow_up_due_at!.getTime() - recovered.verified_at!.getTime()).toBe(30 * 60_000)
      if (isTwoCheckFollowUpState(recState)) {
        expect(Date.parse(recState.checkpoints[1].due_at) - recovered.verified_at!.getTime()).toBe(60 * 60_000)
      }
    } finally {
      if (prevOperators === undefined) delete process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS
      else process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS = prevOperators
    }
  })

  it("never counts a first check delayed past +60m as both checks", async () => {
    const ctx = await createVerifiedAppliedSep({ backdateMinutes: 180 })
    const verifiedAt = ctx.attempt.verified_at!
    const inquire = jest.fn(async (trx: string) => ({
      trx,
      amount: AMOUNT,
      status: 1,
      state: 100,
      terminal: null,
    }))

    // First check runs late at +70m
    const t70 = new Date(verifiedAt.getTime() + 70 * 60_000)
    await reconcileSepFollowUp(app.container, ctx.id, t70, inquire)
    expect(inquire).toHaveBeenCalledTimes(1)

    const mid = await ctx.admissions.retrieveCheckoutAdmission(ctx.id)
    expect(mid.follow_up_passed_at).toBeNull()
    expect(mid.next_check_at).toEqual(new Date(t70.getTime() + 30 * 60_000))
    expect((await (await request(`/admin/orders/${ctx.orderId}/sep-shipment`, adminToken)).json()).eligible).toBe(false)

    // Cannot run second check before +100m
    await reconcileSepFollowUp(app.container, ctx.id, new Date(t70.getTime() + 30 * 60_000 - 1), inquire)
    expect(inquire).toHaveBeenCalledTimes(1)

    // Runs at +100m -> now permitted
    await reconcileSepFollowUp(app.container, ctx.id, new Date(t70.getTime() + 30 * 60_000), inquire)
    expect(inquire).toHaveBeenCalledTimes(2)
    expect((await (await request(`/admin/orders/${ctx.orderId}/sep-shipment`, adminToken)).json()).eligible).toBe(true)
  })

  it.each([
    { label: "success then timeout", cp1: "success", cp2: "timeout" },
    { label: "success then transport failure", cp1: "success", cp2: "connection" },
    { label: "success then ambiguous state -6", cp1: "success", cp2: "ambiguous" },
    { label: "timeout then ambiguous malformed", cp1: "timeout", cp2: "malformed" },
  ] as const)("enforces terminal unpaid cancellation without gateway refund or wallet credit ($label)", async (scenario) => {
    const ctx = await createVerifiedAppliedSep({ backdateMinutes: 120 })
    const refundSpy = jest.spyOn(SepPaymentProvider.prototype, "refundPayment")
    const verifiedAt = ctx.attempt.verified_at!
    const cp1At = new Date(verifiedAt.getTime() + 30 * 60_000)
    const cp2At = new Date(verifiedAt.getTime() + 60 * 60_000)

    const respond = (kind: string) => {
      if (kind === "success") {
        return Promise.resolve({ trx: ctx.fixture.id, amount: AMOUNT, status: 1, state: 100, terminal: null })
      }
      if (kind === "timeout") {
        return Promise.reject(new SepGatewayError("unknown", undefined, "timeout"))
      }
      if (kind === "connection") {
        return Promise.reject(new SepGatewayError("unknown", undefined, "connection", true))
      }
      if (kind === "ambiguous") {
        return Promise.resolve({ trx: ctx.fixture.id, amount: AMOUNT, status: 0, state: -6, terminal: null })
      }
      return Promise.resolve(null)
    }

    try {
      await reconcileSepFollowUp(app.container, ctx.id, cp1At, () => respond(scenario.cp1))
      await reconcileSepFollowUp(app.container, ctx.id, cp2At, () => respond(scenario.cp2))

      // Attempt is marked terminal_unpaid with next_check_at cleared
      const attempt = await ctx.admissions.retrieveCheckoutAdmission(ctx.id)
      expect(attempt.next_check_at).toBeNull()
      expect(attempt.follow_up_passed_at).toBeNull()
      const control = readSepFollowUpState(attempt.follow_up_control)
      expect(isSepFollowUpTerminalUnpaid(control)).toBe(true)

      // Order is canceled; Admin & Store order APIs show payment_status: "not_paid"
      const adminOrderRes = await request(`/admin/orders/${ctx.orderId}`, adminToken)
      expect(adminOrderRes.status).toBe(200)
      const { order: adminOrder } = await adminOrderRes.json()
      expect(adminOrder).toMatchObject({
        id: ctx.orderId,
        status: "canceled",
        payment_status: "not_paid",
        metadata: {
          sep_payment_outcome: {
            status: "unpaid",
            attempt_id: ctx.id,
            gateway_refund_initiated: false,
            wallet_credit_issued: false,
          },
        },
      })

      const storeOrderRes = await request(`/store/orders/${ctx.orderId}`, ctx.auth)
      expect(storeOrderRes.status).toBe(200)
      const { order: storeOrder } = await storeOrderRes.json()
      expect(storeOrder).toMatchObject({
        id: ctx.orderId,
        status: "canceled",
        payment_status: "not_paid",
      })

      // Payment result returns unpaid (never success)
      const resultRes = await request(`/store/payment/results/${ctx.id}`, ctx.auth)
      expect(resultRes.status).toBe(200)
      const resultBody = await resultRes.json()
      expect(resultBody).toMatchObject({
        success: false,
        status: "unpaid",
        tracking_id: ctx.attempt.store_tracking_code,
        payment_review_required: false,
      })
      expect(resultBody.payment).toBeUndefined()

      // Admin SEP attempt detail & filter show unpaid while preserving original capture & calls
      const sepAttemptRes = await request(`/admin/sep-attempts/${ctx.id}`, adminToken)
      expect(sepAttemptRes.status).toBe(200)
      const sepAttemptBody = await sepAttemptRes.json()
      expect(sepAttemptBody.outcome).toBe("unpaid")
      expect(sepAttemptBody.confirmation).toBeTruthy()
      expect(sepAttemptBody.history.length).toBeGreaterThanOrEqual(2)

      // Shipment blocked and fulfillment rejected
      const readiness = await (await request(`/admin/orders/${ctx.orderId}/sep-shipment`, adminToken)).json()
      expect(readiness).toMatchObject({ eligible: false, reason: "canceled", payment_outcome: "unpaid" })
      const fulfillRes = await request(`/admin/orders/${ctx.orderId}/fulfillments`, adminToken, {
        items: [{ id: ctx.itemId, quantity: 1 }],
        location_id: locationId,
        shipping_option_id: freeShippingOptionId,
      })
      expect(fulfillRes.status).toBe(400)

      // Zero gateway refund and zero wallet credit; original capture & ledger accounting intact
      expect(refundSpy).not.toHaveBeenCalled()
      const payment = await app.container.resolve(Modules.PAYMENT).retrievePayment(ctx.paymentId, {
        relations: ["captures", "refunds"],
      })
      expect(payment.captures).toHaveLength(1)
      expect(payment.refunds).toHaveLength(0)

      const cancellations = app.container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
      expect(await cancellations.listOrderCancellations({ order_id: ctx.orderId })).toHaveLength(0)
      expect(await ctx.storeCredit.listAccountTransactions({ account_id: ctx.wallet.id })).toHaveLength(0)

      // Wallet cancellation endpoints deny unpaid canceled order
      const adminCancelInfo = await (await request(`/admin/orders/${ctx.orderId}/cancel-to-wallet`, adminToken)).json()
      expect(adminCancelInfo).toMatchObject({ state: "unavailable", reason_code: "sep_follow_up_unpaid" })
      const storeCancelEligibility = await (await request(`/store/orders/${ctx.orderId}/cancel-to-wallet`, ctx.auth)).json()
      expect(storeCancelEligibility).toEqual({ eligible: false })
    } finally {
      refundSpy.mockRestore()
    }
  })

  it("handles Failed -> Success by scheduling a replacement +30/+60 cycle from the persisted second outcome time", async () => {
    const ctx = await createVerifiedAppliedSep({ backdateMinutes: 300 })
    const verifiedAt = ctx.attempt.verified_at!
    const cp1At = new Date(verifiedAt.getTime() + 30 * 60_000)
    const cp2At = new Date(verifiedAt.getTime() + 60 * 60_000)

    const inquire = jest
      .fn()
      // Cycle 1: Failed -> Success
      .mockRejectedValueOnce(new SepGatewayError("unknown", undefined, "timeout"))
      .mockResolvedValueOnce({ trx: ctx.fixture.id, amount: AMOUNT, status: 1, state: 100, terminal: null })
      // Cycle 2: Success -> Success
      .mockResolvedValueOnce({ trx: ctx.fixture.id, amount: AMOUNT, status: 1, state: 100, terminal: null })
      .mockResolvedValueOnce({ trx: ctx.fixture.id, amount: AMOUNT, status: 1, state: 101, terminal: null })

    await reconcileSepFollowUp(app.container, ctx.id, cp1At, inquire)
    await reconcileSepFollowUp(app.container, ctx.id, cp2At, inquire)

    const afterCycle1 = await ctx.admissions.retrieveCheckoutAdmission(ctx.id)
    expect(afterCycle1.follow_up_passed_at).toBeNull()
    const state2 = readSepFollowUpState(afterCycle1.follow_up_control)
    expect(isTwoCheckFollowUpState(state2)).toBe(true)
    if (!isTwoCheckFollowUpState(state2)) throw new Error("Expected two_check_30_60")
    expect(state2.cycle).toBe(2)
    expect(state2.history).toHaveLength(1)
    const cycle2Start = Date.parse(state2.cycle_started_at)
    expect(state2.cycle_started_at).toBe(state2.history[0].checkpoints[1].completed_at)
    expect(afterCycle1.next_check_at).toEqual(new Date(cycle2Start + 30 * 60_000))

    // Still held before Cycle 2 Check 1
    expect((await (await request(`/admin/orders/${ctx.orderId}/sep-shipment`, adminToken)).json()).eligible).toBe(false)

    // Cycle 2 Check 1 & Check 2 succeed -> Permitted
    const c2p1At = new Date(cycle2Start + 30 * 60_000)
    const c2p2At = new Date(cycle2Start + 60 * 60_000)
    await reconcileSepFollowUp(app.container, ctx.id, new Date(c2p1At.getTime() - 1), inquire)
    expect(inquire).toHaveBeenCalledTimes(2)
    await reconcileSepFollowUp(app.container, ctx.id, c2p1At, inquire)
    await reconcileSepFollowUp(app.container, ctx.id, c2p2At, inquire)
    expect(inquire).toHaveBeenCalledTimes(4)

    expect((await (await request(`/admin/orders/${ctx.orderId}/sep-shipment`, adminToken)).json())).toMatchObject({
      eligible: true,
      reason: null,
      follow_up_cycle: 2,
    })
  })

  it("serializes competing workers, handles deferral/backoff without burning checkpoints, recovers stale claims, and rejects manual approval on +30/+60", async () => {
    const ctx = await createVerifiedAppliedSep({ backdateMinutes: 240 })
    const verifiedAt = ctx.attempt.verified_at!
    const cp1At = new Date(verifiedAt.getTime() + 30 * 60_000)

    // 1. Deferral (SepTerminalDeferredError) preserves checkpoint 1 and honors Retry-After
    const deferredInquire = jest.fn().mockRejectedValueOnce(new SepTerminalDeferredError(20_000, "terminal_backoff"))
    await reconcileSepFollowUp(app.container, ctx.id, cp1At, deferredInquire)
    expect(deferredInquire).toHaveBeenCalledTimes(1)
    const afterDefer = await ctx.admissions.retrieveCheckoutAdmission(ctx.id)
    const deferState = readSepFollowUpState(afterDefer.follow_up_control)
    expect(isTwoCheckFollowUpState(deferState)).toBe(true)
    if (!isTwoCheckFollowUpState(deferState)) throw new Error("Expected two_check_30_60")
    expect(deferState.checkpoints[0].outcome).toBeNull()
    expect(afterDefer.next_check_at!.getTime()).toBeGreaterThanOrEqual(cp1At.getTime() + 20_000)

    // 2. Competing workers serialize to 1 gateway call at eligible time
    const cp1ReadyAt = afterDefer.next_check_at!
    const slowSuccess = jest.fn(async (trx: string) => {
      await new Promise((r) => setTimeout(r, 50))
      return { trx, amount: AMOUNT, status: 1, state: 100, terminal: null }
    })
    await Promise.all([
      reconcileSepFollowUp(app.container, ctx.id, cp1ReadyAt, slowSuccess),
      reconcileSepFollowUp(app.container, ctx.id, cp1ReadyAt, slowSuccess),
    ])
    expect(slowSuccess).toHaveBeenCalledTimes(1)

    // 3. Stale active claim on Check 2 is abandoned at expiry without calling gateway again, resulting in terminal_unpaid (Success -> Failed)
    const afterCp1 = await ctx.admissions.retrieveCheckoutAdmission(ctx.id)
    const cp2At = afterCp1.next_check_at!
    let deliver!: (v: any) => void
    let started!: () => void
    const startedPromise = new Promise<void>((resolve) => { started = resolve })
    const hungInquire = jest.fn(() => {
      started()
      return new Promise<any>((resolve) => { deliver = resolve })
    })
    const staleWorker = reconcileSepFollowUp(app.container, ctx.id, cp2At, hungInquire)
    await startedPromise
    const duringActive = await ctx.admissions.retrieveCheckoutAdmission(ctx.id)
    // Replacement worker reclaims at active expiry (next_check_at)
    await reconcileSepFollowUp(app.container, ctx.id, duringActive.next_check_at!, hungInquire)
    deliver({ trx: ctx.fixture.id, amount: AMOUNT, status: 1, state: 100, terminal: null })
    await staleWorker
    expect(hungInquire).toHaveBeenCalledTimes(1)

    const finalized = await ctx.admissions.retrieveCheckoutAdmission(ctx.id)
    expect(isSepFollowUpTerminalUnpaid(readSepFollowUpState(finalized.follow_up_control))).toBe(true)
    expect((await app.container.resolve(Modules.ORDER).retrieveOrder(ctx.orderId)).status).toBe("canceled")

    // 4. Replay / restart after terminal unpaid makes zero gateway calls
    const neverCalled = jest.fn()
    await reconcileSepFollowUp(app.container, ctx.id, new Date(cp2At.getTime() + 60_000), neverCalled)
    expect(neverCalled).not.toHaveBeenCalled()

    // 5. Manual approval cannot substitute on +30/+60 schedule even if operator is allowlisted
    const prevOps = process.env.SEP_EVIDENCE_OPERATOR_IDS
    process.env.SEP_EVIDENCE_OPERATOR_IDS = operatorId
    try {
      const approveRes = await request(`/admin/orders/${ctx.orderId}/sep-shipment`, adminToken, {
        action: "approve_shipment",
        reason: "Attempt manual override",
        evidence_reference: "REF-1",
        trx: ctx.fixture.id,
        amount: AMOUNT,
        terminal_code: null,
      })
      expect(approveRes.status).toBe(409)
    } finally {
      if (prevOps === undefined) delete process.env.SEP_EVIDENCE_OPERATOR_IDS
      else process.env.SEP_EVIDENCE_OPERATOR_IDS = prevOps
    }
  })

  it("recovers terminal unpaid cancellation and metadata safely after an interruption without duplicate gateway calls", async () => {
    const ctx = await createVerifiedAppliedSep({ backdateMinutes: 120 })
    const verifiedAt = ctx.attempt.verified_at!
    const cp1At = new Date(verifiedAt.getTime() + 30 * 60_000)
    const cp2At = new Date(verifiedAt.getTime() + 60 * 60_000)

    const inquire = jest
      .fn()
      .mockResolvedValueOnce({ trx: ctx.fixture.id, amount: AMOUNT, status: 1, state: 100, terminal: null })
      .mockRejectedValueOnce(new SepGatewayError("unknown", undefined, "timeout"))

    await reconcileSepFollowUp(app.container, ctx.id, cp1At, inquire)

    // Inject transient failure on order update step after cancel step / during unpaid workflow
    const orderService = app.container.resolve(Modules.ORDER)
    const proto = Object.getPrototypeOf(orderService) as { updateOrders: (...args: any[]) => any }
    const origUpdate = proto.updateOrders
    let failOnce = true
    const updateSpy = jest.spyOn(proto, "updateOrders").mockImplementation(async function (this: any, ...args: any[]) {
      if (failOnce && JSON.stringify(args).includes("sep_payment_outcome")) {
        failOnce = false
        throw new Error("Simulated interruption during unpaid status update")
      }
      return origUpdate.apply(this, args)
    })

    try {
      await expect(reconcileSepFollowUp(app.container, ctx.id, cp2At, inquire)).rejects.toThrow(
        "Simulated interruption during unpaid status update",
      )
    } finally {
      updateSpy.mockRestore()
    }

    const mid = await ctx.admissions.retrieveCheckoutAdmission(ctx.id)
    expect(isSepFollowUpTerminalUnpaid(readSepFollowUpState(mid.follow_up_control))).toBe(true)
    expect(mid.next_check_at).toBeTruthy()

    // Retry at next_check_at finishes cancellation & metadata with ZERO extra gateway calls
    await reconcileSepFollowUp(app.container, ctx.id, mid.next_check_at!, inquire)
    expect(inquire).toHaveBeenCalledTimes(2)

    const recovered = await ctx.admissions.retrieveCheckoutAdmission(ctx.id)
    expect(recovered.next_check_at).toBeNull()
    const order = await (await request(`/admin/orders/${ctx.orderId}`, adminToken)).json()
    expect(order.order).toMatchObject({ status: "canceled", payment_status: "not_paid" })
  })

  it("preserves wallet-paid order fulfillment with zero SEP hold", async () => {
    const email = `wallet-fulfill-${randomUUID()}@example.test`
    const customer = await app.container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
    const storeCredit = app.container.resolve<IStoreCreditModuleService>("store_credit")
    const wallet = await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
    await storeCredit.creditAccounts([{ account_id: wallet.id, amount: AMOUNT * 2, reference: "seed", reference_id: randomUUID() }])

    const cartService = app.container.resolve(Modules.CART)
    const cart = await cartService.createCarts({
      customer_id: customer.id,
      email,
      region_id: regionId,
      sales_channel_id: salesChannelId,
      currency_code: "irr",
      shipping_address: { address_1: "Wallet address", country_code: "ir" },
      items: [{ title: "Wallet Item", quantity: 1, unit_price: AMOUNT, requires_shipping: false }],
    })
    await cartService.addShippingMethods(cart.id, [
      { name: "Manual test shipping", shipping_option_id: freeShippingOptionId, amount: 0 },
    ])
    const auth = token(customer.id, "customer")
    const { quote_revision } = await (await request(`/store/carts/${cart.id}/refresh-pricing`, auth, {})).json()
    const { result } = await completeCartWithStoreCreditWorkflow(app.container).run({
      input: { cart_id: cart.id, customer_id: customer.id, quote_revision },
    })
    const walletOrderId = result.order_id!
    const readiness = await (await request(`/admin/orders/${walletOrderId}/sep-shipment`, adminToken)).json()
    expect(readiness).toMatchObject({ sep: false, eligible: true, reason: null, payment_outcome: null })

    const order = await app.container.resolve(Modules.ORDER).retrieveOrder(walletOrderId, { relations: ["items"] })
    const fulfill = await request(`/admin/orders/${walletOrderId}/fulfillments`, adminToken, {
      items: [{ id: order.items![0].id, quantity: 1 }],
      location_id: locationId,
      shipping_option_id: freeShippingOptionId,
    })
    expect(fulfill.status).toBe(200)
  })
})
