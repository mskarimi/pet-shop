import { randomUUID } from "node:crypto"
import { setTimeout as wait } from "node:timers/promises"
import { ContainerRegistrationKeys, generateJwtToken, MathBN, Modules } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createRegionsWorkflow,
  createServiceZonesWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"
import { runSepReconciliation } from "../../src/jobs/reconcile-sep"
import reconcileWalletSepJob from "../../src/jobs/reconcile-wallet-sep"
import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import { resolveOriginalCheckoutSep } from "../../src/workflows/cart/resolve-original-sep"
import { resolveOriginalWalletSep } from "../../src/workflows/wallet/resolve-original-sep"
import { jibimoClient, SepGatewayError } from "../../src/modules/payment-sep/jibimo-client"
import {
  createPostgresSepTerminalLimiter,
  type PgConnectionLike,
} from "../../src/modules/payment-sep/terminal-limiter"
import { WALLET_TOP_UP_MODULE } from "../../src/modules/wallet-top-up"
import type WalletTopUpService from "../../src/modules/wallet-top-up/service"
import { checkoutAdmissions, withCartAdmission } from "../../src/workflows/cart/admission"
import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { reconcileSepPayment, signalSep } from "../../src/workflows/cart/reconcile-sep"
import { startSepWorkflow, withSepAttempt } from "../../src/workflows/cart/start-fixture-sep"
import { initiateWalletTopUpWorkflow } from "../../src/workflows/wallet/initiate-top-up"
import {
  createLiveWalletSepAdapter,
  reconcileFixtureWalletSep,
  reconcileWalletSepTopUp,
  signalWalletSepTopUp,
} from "../../src/workflows/wallet/reconcile-sep-top-up"
import { withWalletTopUpAttempt } from "../../src/workflows/wallet/wallet-lock"
import { fixtureTerminal } from "../sep-terminal-fixture"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(60_000)

describe("SEP rollout rehearsal", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  const amount = 150_000
  const terminal = "123456"
  const legacyCount = 9

  beforeAll(async () => { app = await startSepTestApp() })
  afterAll(async () => { await app?.shutdown() })

  async function assertWorkerCutover(
    lock: (work: () => Promise<void>) => Promise<void>,
    reconcile: () => Promise<void>,
    inquire: jest.Mock,
  ) {
    let entered!: () => void
    let drain!: () => void
    const enteredLock = new Promise<void>((resolve) => { entered = resolve })
    const draining = new Promise<void>((resolve) => { drain = resolve })
    // The pre-transition worker and the replacement use the same durable attempt lock.
    const oldWorker = lock(async () => { entered(); await draining })
    await enteredLock
    const newWorkers = [reconcile(), reconcile()]
    try {
      await wait(25)
      expect(inquire).not.toHaveBeenCalled()
    } finally {
      drain()
      await Promise.all([oldWorker, ...newWorkers])
    }
  }

  function legacyFacts() {
    const trx = `rehearsal-${randomUUID()}`
    const issued = new Date(Date.now() - 12 * 60_000)
    return {
      trx, issued,
      fields: {
        gateway_transaction_id: trx,
        gateway_link: `https://api.jibimo.com/v2/ipg/redirect/${trx}`,
        gateway_expected_terminal: terminal,
        gateway_request_started_at: new Date(issued.getTime() - 2_000),
        gateway_retry_count: legacyCount,
        gateway_evidence: { history: [{
          trx, operation: "request", http_status: 200, state: 0, observed_at: issued.toISOString(),
        }] },
      },
    }
  }

  it("transitions an overdue checkout reservation once and restarts an unrecorded Verify with Inquiry", async () => {
    const admissions = checkoutAdmissions(app.container)
    const { trx, issued, fields } = legacyFacts()
    const original = await admissions.createCheckoutAdmissions({
      ...fields, cart_id: randomUUID(), customer_id: randomUUID(),
      method: "sep", status: "reserved", currency_code: "irr", amount,
    })
    await admissions.claimSepTransaction({
      namespace: "live", gateway_transaction_id: trx, payable_link: fields.gateway_link,
      purpose: "checkout", attempt_id: original.id,
    })
    const verify = await admissions.startSepGatewayCall({
      attempt_id: original.id, operation: "verify", requested_at: new Date(issued.getTime() + 1000),
    })
    const now = new Date()
    const adapter = {
      inquire: jest.fn().mockResolvedValue(null),
      verify: jest.fn(),
    }
    await reconcileSepPayment(app.container, original.id, now, adapter)
    expect(adapter.inquire).not.toHaveBeenCalled()
    const migrated = await admissions.retrieveCheckoutAdmission(original.id)
    expect(migrated).toMatchObject({
      active: true, link_issued_at: issued, gateway_retry_count: legacyCount, inquiry_slots_completed: 0,
    })
    expect(migrated.next_check_at!.getTime() - issued.getTime()).toBe(660_000)

    await assertWorkerCutover(
      (work) => withSepAttempt(app.container, original.id, work),
      () => reconcileSepPayment(app.container, original.id, now, adapter),
      adapter.inquire,
    )
    expect(adapter.inquire).toHaveBeenCalledTimes(1)
    expect(adapter.inquire.mock.calls[0][0].gateway_transaction_id).toBe(trx)
    expect(adapter.verify).not.toHaveBeenCalled()
    expect(await admissions.retrieveSepGatewayCall(verify.id)).toMatchObject({
      operation: "verify", observation: { outcome: "abandoned" },
    })
    expect(await admissions.retrieveCheckoutAdmission(original.id)).toMatchObject({
      active: true, gateway_retry_count: legacyCount, inquiry_slots_completed: 1,
    })

    const unknown = await admissions.createCheckoutAdmissions({
      ...fields, gateway_transaction_id: null, gateway_link: null, gateway_evidence: null,
      customer_id: original.customer_id, cart_id: randomUUID(), method: "sep", status: "reserved",
      currency_code: "irr", amount,
    })
    await reconcileSepPayment(app.container, unknown.id, now, adapter)
    expect(await withCartAdmission(app.container, unknown.cart_id, () => admissions.activeForCart(unknown.cart_id)))
      .toMatchObject({ active: true, status: "review", link_issued_at: null, inquiry_slots_completed: 0 })
    expect(adapter.inquire).toHaveBeenCalledTimes(1)
  })

  it("transitions an issued wallet attempt while preserving unknown and credited legacy holds", async () => {
    const topUps = app.container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
    const { trx, issued, fields } = legacyFacts()
    const make = (values: Partial<Parameters<typeof topUps.createWalletTopUps>[0]>) => topUps.createWalletTopUps({
      customer_id: randomUUID(), payment_reference: randomUUID(), gateway: "sep", status: "pending",
      currency_code: "irr", amount, active_unresolved: true, issuance_state: "issued", ...fields, ...values,
    })
    const original = await make({ next_check_at: issued })
    const verify = await topUps.startGatewayCall({
      top_up_id: original.id, operation: "verify", requested_at: new Date(issued.getTime() + 1000),
    })
    const adapter = {
      inquire: jest.fn().mockResolvedValue(null),
      verify: jest.fn(),
    }
    const now = new Date()
    await reconcileWalletSepTopUp(app.container, original.id, now, adapter)
    const migrated = await topUps.retrieveWalletTopUp(original.id)
    expect(migrated).toMatchObject({
      link_issued_at: issued, active_unresolved: true, gateway_retry_count: legacyCount, inquiry_slots_completed: 0,
    })
    expect(migrated.next_check_at!.getTime() - issued.getTime()).toBe(660_000)
    await assertWorkerCutover(
      (work) => withWalletTopUpAttempt(app.container, original.id, work),
      () => reconcileWalletSepTopUp(app.container, original.id, now, adapter),
      adapter.inquire,
    )
    expect(adapter.inquire).toHaveBeenCalledTimes(1)
    expect(adapter.inquire.mock.calls[0][0].gateway_transaction_id).toBe(trx)
    expect(adapter.verify).not.toHaveBeenCalled()
    expect(await topUps.retrieveWalletTopUpGatewayCall(verify.id)).toMatchObject({
      operation: "verify", observation: { outcome: "abandoned" },
    })
    expect(await topUps.retrieveWalletTopUp(original.id)).toMatchObject({
      active_unresolved: true, gateway_retry_count: legacyCount, inquiry_slots_completed: 1,
    })

    const unknown = await make({
      gateway_transaction_id: null, gateway_link: null, gateway_evidence: null,
      issuance_state: "claiming", issuance_claim_expires_at: issued, next_check_at: issued,
    })
    await reconcileWalletSepTopUp(app.container, unknown.id, now, adapter)
    expect(await topUps.retrieveWalletTopUp(unknown.id)).toMatchObject({
      issuance_state: "abandoned_unknown", active_unresolved: true, link_issued_at: null,
    })

    const creditRef = `sc_trx_rehearsal_${randomUUID()}`
    const creditTrx = `credited-${randomUUID()}`
    const credited = await make({
      gateway_transaction_id: creditTrx, gateway_link: null, gateway_evidence: null,
      status: "succeeded", issuance_state: "credited", verified_amount: amount, verified_at: issued,
      store_credit_transaction_id: creditRef, next_check_at: issued,
    })
    adapter.inquire.mockResolvedValue({ trx: creditTrx, amount, terminal, status: 1, state: 100 })
    await reconcileWalletSepTopUp(app.container, credited.id, now, adapter)
    expect(await topUps.retrieveWalletTopUp(credited.id)).toMatchObject({
      status: "succeeded", issuance_state: "credited", active_unresolved: true, link_closed_at: null,
      store_credit_transaction_id: creditRef, verified_at: issued, inquiry_slots_completed: 0,
    })
  })

  it("quarantines the unscheduled legacy wallet hold through the normal job and resolves it only with fresh operator evidence", async () => {
    const topUps = app.container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
    const { trx, issued, fields } = legacyFacts()
    const history = [...fields.gateway_evidence.history, {
      trx, operation: "inquire", http_status: 200, state: 0, observed_at: new Date().toISOString(),
    }]
    const original = await topUps.createWalletTopUps({
      ...fields, customer_id: randomUUID(), payment_reference: randomUUID(),
      gateway: "sep", status: "pending", currency_code: "irr", amount,
      active_unresolved: true, issuance_state: "issued", next_check_at: null,
      gateway_evidence: { history },
    })
    const actor = randomUUID()
    const keys = ["NODE_ENV", "SEP_PROVIDER_MODE", "JIBIMO_API_KEY", "SEP_TERMINAL_CODE"] as const
    const saved = keys.map((key) => process.env[key])
    const transport = jest.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      if (String(input) !== `https://api.jibimo.com/v2/ipg/trx/${trx}`) return new Response(null, { status: 503 })
      expect(options?.method).toBe("GET")
      expect(options?.headers).toMatchObject({ "X-API-KEY": "local-rehearsal-only" })
      return Response.json({ tracking_id: trx, amount, status: 0, state_code: 0 })
    })
    try {
      process.env.NODE_ENV = "development"
      process.env.SEP_PROVIDER_MODE = "real"
      process.env.JIBIMO_API_KEY = "local-rehearsal-only"
      process.env.SEP_TERMINAL_CODE = terminal

      await reconcileWalletSepJob(app.container)
      await reconcileWalletSepJob(app.container)
      const originalRequests = () => transport.mock.calls.filter(([url]) => String(url).endsWith(`/trx/${trx}`))
      expect(originalRequests()).toHaveLength(0)
      expect(await topUps.retrieveWalletTopUp(original.id)).toMatchObject({
        issuance_state: "review", status: "processing", active_unresolved: true,
        link_issued_at: issued, next_check_at: null, gateway_evidence: { history },
      })
      const other = await topUps.createWalletTopUps({
        customer_id: randomUUID(), payment_reference: randomUUID(), gateway: "sep",
        status: "failed", amount, currency_code: "irr", issuance_state: "terminal_unpaid",
      })
      const callForOther = await topUps.startGatewayCall({ top_up_id: other.id, operation: "inquire", requested_at: issued })
      await topUps.finishGatewayCall(callForOther.id, {
        trx, amount, terminal: null, status: 0, state: 0, outcome: "response", source: "operator",
      }, issued)
      const decision = {
        action: "reject" as const, decision_id: randomUUID(), evidence_call_id: callForOther.id,
        reason: "Original sanitized attempt expired unpaid",
      }
      await expect(resolveOriginalWalletSep(app.container, original.id, actor, decision)).rejects.toThrow()
      const recheck = await resolveOriginalWalletSep(app.container, original.id, actor, { action: "recheck" })
      expect(originalRequests()).toHaveLength(1)
      expect(await topUps.retrieveWalletTopUp(original.id)).toMatchObject({ active_unresolved: true })
      const [first] = await topUps.listWalletTopUpGatewayCalls({ top_up_id: original.id })
      expect(recheck).toMatchObject({ recheck: { evidence_call_id: first.id, outcome: "response", state: 0 } })
      const later = await topUps.startGatewayCall({
        top_up_id: original.id, operation: "inquire", requested_at: new Date(first.requested_at.getTime() + 1),
      })
      await topUps.finishGatewayCall(later.id, { outcome: "timeout", source: "operator" }, new Date(), {}, false)
      await expect(resolveOriginalWalletSep(app.container, original.id, actor, {
        ...decision, evidence_call_id: first.id,
      })).rejects.toThrow()
      await topUps.updateWalletTopUpGatewayCalls({
        id: later.id, requested_at: new Date(Date.now() - 15_001),
      })
      await topUps.updateWalletTopUpGatewayCalls({
        id: first.id, requested_at: new Date(Date.now() - 16_000),
      })
      await resolveOriginalWalletSep(app.container, original.id, actor, { action: "recheck" })
      const [latest] = await topUps.listWalletTopUpGatewayCalls({
        top_up_id: original.id,
      }, { order: { requested_at: "DESC" } })
      await expect(resolveOriginalWalletSep(app.container, original.id, actor, {
        ...decision, evidence_call_id: latest.id,
      })).resolves.toMatchObject({ action: "reject", actor_id: actor, expired_unpaid: true })
      expect(await topUps.retrieveWalletTopUp(original.id)).toMatchObject({
        issuance_state: "terminal_unpaid", active_unresolved: false, store_credit_transaction_id: null,
      })
    } finally {
      transport.mockRestore()
      keys.forEach((key, index) => {
        if (saved[index] === undefined) delete process.env[key]
        else process.env[key] = saved[index]
      })
      await topUps.updateWalletTopUps({ id: original.id, next_check_at: null, active_unresolved: false })
    }
  })

  async function issuedAttempt(
    purpose: "checkout" | "wallet_top_up",
    claimPurpose = purpose,
  ) {
    const admissions = checkoutAdmissions(app.container)
    const topUps = app.container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
    const { trx, issued, fields } = legacyFacts()
    const boundary = issued.getTime() + 660_000
    const timing = { link_issued_at: issued, link_expires_at: new Date(boundary - 60_000), next_check_at: issued }
    const original = purpose === "checkout"
      ? await admissions.createCheckoutAdmissions({
          ...fields, ...timing, cart_id: randomUUID(), customer_id: randomUUID(),
          method: "sep", status: "reserved", currency_code: "irr", amount,
        })
      : await topUps.createWalletTopUps({
          ...fields, ...timing, customer_id: randomUUID(), payment_reference: randomUUID(),
          gateway: "sep", status: "pending", currency_code: "irr", amount,
          active_unresolved: true, issuance_state: "issued",
        })
    await admissions.claimSepTransaction({
      namespace: "live", gateway_transaction_id: trx, payable_link: fields.gateway_link,
      purpose: claimPurpose, attempt_id: original.id,
    })

    return { admissions, topUps, trx, boundary, original }
  }

  it.each(["checkout", "wallet_top_up"] as const)("%s evaluates expiry at Inquiry dispatch under lock contention", async (purpose) => {
    const { admissions, topUps, trx, boundary, original } = await issuedAttempt(purpose)
    const evidence = { trx, amount, terminal: null, status: 0, state: 0 }
    const adapter = { inquire: jest.fn(async () => { await wait(600); return evidence }), verify: jest.fn() }
    const reconcile = (now: Date) => purpose === "checkout"
      ? reconcileSepPayment(app.container, original.id, now, adapter)
      : reconcileWalletSepTopUp(app.container, original.id, now, adapter)
    const calls = () => purpose === "checkout"
      ? admissions.listSepGatewayCalls({ attempt_id: original.id }, { order: { requested_at: "ASC" } })
      : topUps.listWalletTopUpGatewayCalls({ top_up_id: original.id }, { order: { requested_at: "ASC" } })
    const active = async () => purpose === "checkout"
      ? (await admissions.retrieveCheckoutAdmission(original.id)).active
      : (await topUps.retrieveWalletTopUp(original.id)).active_unresolved

    const before = new Date(boundary - 450)
    await reconcile(before)
    expect(await active()).toBe(true)
    const [early] = await calls()
    expect(Date.parse(String(early.observation?.dispatched_at))).toBeLessThan(boundary)
    expect(early.completed_at!.getTime()).toBeGreaterThan(boundary)

    // Model another due callback or worker without waiting for the retry interval.
    if (purpose === "checkout") await admissions.updateCheckoutAdmissions({ id: original.id, next_check_at: before })
    else await topUps.updateWalletTopUps({ id: original.id, next_check_at: before })
    adapter.inquire.mockResolvedValue(evidence)
    let entered!: () => void
    const acquired = new Promise<void>((resolve) => { entered = resolve })
    const pause = async () => { entered(); await wait(600) }
    const holding = purpose === "checkout"
      ? withSepAttempt(app.container, original.id, pause)
      : withWalletTopUpAttempt(app.container, original.id, pause)
    await acquired
    await Promise.all([holding, reconcile(before)])
    expect(await active()).toBe(false)
    const [, late] = await calls()
    expect(Date.parse(String(late.observation?.dispatched_at))).toBeGreaterThanOrEqual(boundary)
    expect(late.observation).toMatchObject({ expired_unpaid: true })
    expect(adapter.verify).not.toHaveBeenCalled()
  })

  describe.each(["checkout", "wallet_top_up"] as const)("%s expiry correlation", (purpose) => {
    it.each(["transaction", "amount", "fractional amount", "terminal", "ownership", "state 99", "Verify", "timeout", "local financial record"] as const)(
      "retains the original hold for %s", async (scenario) => {
        const opposite = purpose === "checkout" ? "wallet_top_up" : "checkout"
        const { admissions, topUps, trx, boundary, original } = await issuedAttempt(
          purpose, scenario === "ownership" ? opposite : purpose,
        )
        const financialRef = scenario === "local financial record" ? randomUUID() : null
        if (financialRef) {
          if (purpose === "checkout") await admissions.updateCheckoutAdmissions({
            id: original.id, wallet_credit_transaction_id: financialRef,
          })
          else await topUps.updateWalletTopUps({ id: original.id, store_credit_transaction_id: financialRef })
        }
        if (scenario === "Verify") {
          const cbAt = new Date(boundary - 1000)
          if (purpose === "checkout") await admissions.updateCheckoutAdmissions({ id: original.id, callback_received_at: cbAt })
          else await topUps.updateWalletTopUps({ id: original.id, callback_received_at: cbAt })
        }
        const now = new Date(boundary)
        const unpaid = { trx, amount, terminal: null, status: 0, state: 0 }
        const overrides = {
          transaction: { trx: randomUUID() },
          amount: { amount: amount + 1 },
          "fractional amount": { amount: amount + 0.1 },
          terminal: { terminal: "987654" },
          "state 99": { state: 99 },
          Verify: { state: 99 },
          ownership: {},
          timeout: {},
          "local financial record": {},
        }
        const adapter = {
          inquire: jest.fn(async () => {
            if (scenario === "timeout") throw new SepGatewayError("unknown", undefined, "timeout")
            return { ...unpaid, ...overrides[scenario] }
          }),
          verify: jest.fn().mockResolvedValue(unpaid),
        }
        if (purpose === "checkout") {
          await reconcileSepPayment(app.container, original.id, now, adapter)
          expect(await admissions.retrieveCheckoutAdmission(original.id)).toMatchObject({
            active: true, wallet_credit_transaction_id: financialRef,
          })
          await admissions.updateCheckoutAdmissions({ id: original.id, next_check_at: null })
        } else {
          await reconcileWalletSepTopUp(app.container, original.id, now, adapter)
          expect(await topUps.retrieveWalletTopUp(original.id)).toMatchObject({
            active_unresolved: true, store_credit_transaction_id: financialRef,
          })
          await topUps.updateWalletTopUps({ id: original.id, next_check_at: null })
        }
        expect(adapter.inquire).toHaveBeenCalledTimes(scenario === "ownership" ? 0 : 1)
        expect(adapter.verify).toHaveBeenCalledTimes(scenario === "Verify" ? 1 : 0)
      },
    )
  })

  it("measures mixed checkout Verify priority, wallet throttle and follow-up timing with one provider lane", async () => {
    const admissions = checkoutAdmissions(app.container)
    const topUps = app.container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
    const orderFacts = legacyFacts()
    const walletFacts = legacyFacts()
    const due = new Date(Date.now() - 1_000)
    const now = new Date()
    const callbackAt = new Date(now.getTime() - 29 * 60_000 - 55_000)
    const checkout = await admissions.createCheckoutAdmissions({
      ...orderFacts.fields, customer_id: randomUUID(), cart_id: randomUUID(), method: "sep",
      status: "reserved", currency_code: "irr", amount, next_check_at: due, link_issued_at: orderFacts.issued,
      callback_received_at: callbackAt,
    })
    const wallet = await topUps.createWalletTopUps({
      ...walletFacts.fields, customer_id: randomUUID(), payment_reference: randomUUID(), gateway: "sep",
      status: "pending", currency_code: "irr", amount, issuance_state: "issued", active_unresolved: true,
      next_check_at: due, link_issued_at: walletFacts.issued,
    })
    await admissions.claimSepTransaction({
      namespace: "live", gateway_transaction_id: orderFacts.trx, purpose: "checkout", attempt_id: checkout.id,
      payable_link: orderFacts.fields.gateway_link,
    })
    await admissions.claimSepTransaction({
      namespace: "live", gateway_transaction_id: walletFacts.trx, purpose: "wallet_top_up", attempt_id: wallet.id,
    })

    const budget = fixtureTerminal(1)
    let inquiryStarted!: () => void
    const activeInquiry = new Promise<void>((resolve) => { inquiryStarted = resolve })
    let walletQueued!: () => void
    const waiting = new Promise<void>((resolve) => { walletQueued = resolve })
    let unblock!: () => void
    const occupied = new Promise<void>((resolve) => { unblock = resolve })
    let verifyQueued!: () => void
    const queued = new Promise<void>((resolve) => { verifyQueued = resolve })
    const orderWork = reconcileSepPayment(app.container, checkout.id, now, {
      inquire: () => budget.run("checkout Inquiry", "fallback", due, async () => {
        void budget.run("existing Request", "fallback", due, () => occupied)
        inquiryStarted()
        await waiting
        return { trx: orderFacts.trx, amount, terminal, status: 0, state: 99 }
      }),
      verify: (trx) => {
        const work = budget.run("checkout Verify", "verify", new Date(callbackAt.getTime() + 30 * 60_000), async () => {
          expect(trx).toBe(orderFacts.trx)
          await wait(20)
          return { trx, amount, terminal, status: 0, state: -6 }
        })
        verifyQueued()
        return work
      },
    })
    await Promise.race([activeInquiry, orderWork.then(() => { throw new Error("Checkout skipped Inquiry") })])
    const walletAdapter = createLiveWalletSepAdapter(jibimoClient({
      terminal, apiKey: "fixture-terminal", returnUrl: "https://fixture.invalid/wallet/return",
    }, async () => {
      await wait(20)
      return new Response(null, { status: 429, headers: { "Retry-After": "25" } })
    }))
    const walletWork = reconcileWalletSepTopUp(app.container, wallet.id, new Date(), {
      inquire: (attempt) => {
        const work = budget.run("wallet Inquiry", "fallback", due, () => walletAdapter.inquire(attempt))
        walletQueued()
        return work
      },
      verify: jest.fn(),
    })
    try {
      await Promise.race([waiting, walletWork.then(() => { throw new Error("Wallet skipped Inquiry") })])
      await Promise.race([queued, orderWork.then(() => { throw new Error("Checkout skipped Verify") })])
      expect(budget.measurements.map(({ name }) => name)).toEqual(["checkout Inquiry", "existing Request"])
      expect((await topUps.retrieveWalletTopUp(wallet.id)).inquiry_slots_completed).toBe(0)
    } finally {
      unblock()
    }
    await Promise.all([orderWork, walletWork])
    expect(budget.peak).toBe(1)
    expect(budget.measurements.map(({ name }) => name)).toEqual([
      "checkout Inquiry", "existing Request", "checkout Verify", "wallet Inquiry",
    ])
    const orderCall = (await admissions.listSepGatewayCalls({ attempt_id: checkout.id, operation: "verify" }))[0]
    const walletCall = (await topUps.listWalletTopUpGatewayCalls({ top_up_id: wallet.id, operation: "inquire" }))[0]
    const orderAfter = await admissions.retrieveCheckoutAdmission(checkout.id)
    const walletAfter = await topUps.retrieveWalletTopUp(wallet.id)
    expect(orderAfter.inquiry_slots_completed).toBe(1)
    expect(walletAfter.inquiry_slots_completed).toBe(1)
    expect(orderAfter.next_check_at!.getTime() - orderCall.completed_at!.getTime()).toBe(15_000)
    expect(walletAfter.next_check_at!.getTime() - walletCall.completed_at!.getTime()).toBe(25_000)
    expect(walletAfter.active_unresolved).toBe(true)
    expect(walletCall.observation).toMatchObject({ http_status: 429, retry_after_ms: 25_000 })
    console.info("SEP fixture capacity", JSON.stringify({
      peak: budget.peak, measurements: budget.measurements, checkoutFollowUpDueMs: 15_000, walletBackoffMs: 25_000,
    }))
  })

  it("quarantines legacy checkout without a valid claim to ownership review and requires separate recovery and decision (ORDER-14)", async () => {
    const admissions = checkoutAdmissions(app.container)
    const { trx, issued, fields } = legacyFacts()
    const history = [...fields.gateway_evidence.history, {
      trx, operation: "inquire", http_status: 200, state: 0, observed_at: new Date().toISOString(),
    }]
    const legacyNoClaim = await admissions.createCheckoutAdmissions({
      ...fields,
      cart_id: randomUUID(),
      customer_id: randomUUID(),
      method: "sep",
      status: "reserved",
      currency_code: "irr",
      amount,
      next_check_at: issued,
      gateway_evidence: { history },
    })

    const colliding = await admissions.createCheckoutAdmissions({
      ...legacyFacts().fields,
      cart_id: randomUUID(),
      customer_id: randomUUID(),
      method: "sep",
      status: "reserved",
      currency_code: "irr",
      amount,
    })
    const collidingTrx = colliding.gateway_transaction_id!
    await admissions.claimSepTransaction({
      namespace: "live",
      gateway_transaction_id: collidingTrx,
      payable_link: colliding.gateway_link!,
      purpose: "checkout",
      attempt_id: colliding.id,
    })

    const keys = ["NODE_ENV", "SEP_PROVIDER_MODE", "JIBIMO_API_KEY", "SEP_TERMINAL_CODE", "STOREFRONT_PUBLIC_ORIGIN"] as const
    const saved = keys.map((key) => process.env[key])
    const eventBus = app.container.resolve(Modules.EVENT_BUS)
    const emitSpy = jest.spyOn(eventBus, "emit")
    const realFetch = globalThis.fetch
    const jibimoSpy = jest.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      const url = String(input)
      if (url.startsWith(app.baseUrl)) return realFetch(input, options)
      if (url === `https://api.jibimo.com/v2/ipg/trx/${trx}`) {
        return Response.json({ tracking_id: trx, amount, status: 0, state_code: 0 })
      }
      return new Response(null, { status: 503 })
    })

    const actor = randomUUID()
    try {
      process.env.NODE_ENV = "development"
      process.env.SEP_PROVIDER_MODE = "real"
      process.env.JIBIMO_API_KEY = "local-rehearsal-only"
      process.env.SEP_TERMINAL_CODE = terminal
      process.env.STOREFRONT_PUBLIC_ORIGIN = "http://127.0.0.1:8000"

      // 1. Callback without valid claim returns 404 before recording callback or dispatching work
      const cbBefore = await realFetch(`${app.baseUrl}/payment/gateways/sep/callback?trx=${trx}`, { redirect: "manual" })
      expect(cbBefore.status).toBe(404)
      expect(emitSpy).not.toHaveBeenCalledWith(expect.objectContaining({ name: "sep.checkout.callback-received" }))
      expect((await admissions.retrieveCheckoutAdmission(legacyNoClaim.id)).callback_received_at).toBeNull()

      // 2. Cutover via normal job puts it in ownership review before ordinary reconciliation runs
      await runSepReconciliation(app.container, new Date())
      await runSepReconciliation(app.container, new Date())
      const trxRequests = () => jibimoSpy.mock.calls.filter(([u]) => String(u).endsWith(`/trx/${trx}`))
      expect(trxRequests()).toHaveLength(0)
      expect(await admissions.findSepTransactionClaim("live", trx)).toBeNull()
      const quarantined = await admissions.retrieveCheckoutAdmission(legacyNoClaim.id)
      expect(quarantined).toMatchObject({
        status: "review",
        active: true,
        next_check_at: null,
        link_issued_at: issued,
        gateway_evidence: { history },
        reconciliation_state: { ownership_review_required: true },
      })

      // 3. Conflicting recovery cannot steal another attempt's claim
      await expect(resolveOriginalCheckoutSep(app.container, legacyNoClaim.id, actor, {
        action: "recover_ownership",
        decision_id: randomUUID(),
        trx: collidingTrx,
        payable_link: colliding.gateway_link!,
        reason: "Attempt conflicting recovery",
      })).rejects.toThrow()
      expect((await admissions.findSepTransactionClaim("live", collidingTrx))?.attempt_id).toBe(colliding.id)

      // 4. Exact verified ownership recovery restores claim only; stays in review with no dispatch
      const recovery = await resolveOriginalCheckoutSep(app.container, legacyNoClaim.id, actor, {
        action: "recover_ownership",
        decision_id: randomUUID(),
        trx,
        payable_link: fields.gateway_link,
        reason: "Verified legacy checkout issuance evidence",
      })
      expect(recovery).toMatchObject({ action: "recover_ownership", trx, actor_id: actor })
      expect(JSON.stringify(recovery)).not.toContain(fields.gateway_link)
      expect((await admissions.findSepTransactionClaim("live", trx))?.attempt_id).toBe(legacyNoClaim.id)
      const afterRecovery = await admissions.retrieveCheckoutAdmission(legacyNoClaim.id)
      expect(afterRecovery).toMatchObject({
        status: "review",
        active: true,
        next_check_at: null,
        reconciliation_state: { ownership_review_required: false },
      })
      expect(emitSpy).not.toHaveBeenCalledWith(expect.objectContaining({ name: "sep.checkout.callback-received" }))
      expect(trxRequests()).toHaveLength(0)

      // 5. Normal job still leaves reviewed attempt held; operator must recheck + reject separately
      await runSepReconciliation(app.container, new Date())
      expect(trxRequests()).toHaveLength(0)
      const recheck = await resolveOriginalCheckoutSep(app.container, legacyNoClaim.id, actor, { action: "recheck" }) as {
        recheck: { evidence_call_id: string; outcome: string; state: number }
      }
      expect(trxRequests()).toHaveLength(1)
      expect(recheck.recheck.state).toBe(0)
      await expect(resolveOriginalCheckoutSep(app.container, legacyNoClaim.id, actor, {
        action: "reject",
        decision_id: randomUUID(),
        evidence_call_id: recheck.recheck.evidence_call_id,
        reason: "Expired unpaid after ownership recovery",
      })).resolves.toMatchObject({ action: "reject", expired_unpaid: true })
      expect(await admissions.retrieveCheckoutAdmission(legacyNoClaim.id)).toMatchObject({
        status: "released",
        active: false,
      })
    } finally {
      emitSpy.mockRestore()
      jibimoSpy.mockRestore()
      keys.forEach((key, index) => {
        if (saved[index] === undefined) delete process.env[key]
        else process.env[key] = saved[index]
      })
      await admissions.updateCheckoutAdmissions({ id: colliding.id, active: false, status: "released", next_check_at: null })
    }
  })

  it("enforces PostgreSQL cross-worker terminal concurrency, Verify priority, J4 queue suppression, and shared 429 backoff without burning slots", async () => {
    const pg = app.container.resolve<PgConnectionLike>(ContainerRegistrationKeys.PG_CONNECTION)
    const admissions = checkoutAdmissions(app.container)
    const topUps = app.container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
    const pgTerminal = String(900_000 + Math.floor(Math.random() * 90_000))
    const workerA = createPostgresSepTerminalLimiter(pg, {
      maxConcurrency: 1,
      pollIntervalMs: 10,
      defaultWaitBudgetMs: 2_500,
      verifyWaitBudgetMs: 2_500,
    })
    const workerB = createPostgresSepTerminalLimiter(pg, {
      maxConcurrency: 1,
      pollIntervalMs: 10,
      defaultWaitBudgetMs: 2_500,
      verifyWaitBudgetMs: 2_500,
    })

    try {
      // 1. Reap stale expired lease and serialize mixed Request/Inquiry/Verify/Recheck across two worker instances.
      await pg.raw(
        "INSERT INTO sep_terminal_lease (id, terminal_code, operation, purpose, priority, deadline_at, state, acquired_at, expires_at, created_at) " +
        "VALUES (?, ?, 'inquire', 'checkout', 3, ?, 'active', ?, ?, ?)",
        [
          `stale-${randomUUID()}`,
          pgTerminal,
          new Date(Date.now() - 60_000).toISOString(),
          new Date(Date.now() - 40_000).toISOString(),
          new Date(Date.now() - 5_000).toISOString(),
          new Date(Date.now() - 40_000).toISOString(),
        ],
      )

      let active = 0
      let peak = 0
      const order: string[] = []
      let releaseHolder!: () => void
      const holderBusy = new Promise<void>((resolve) => { releaseHolder = resolve })
      let holderEntered!: () => void
      const holderStarted = new Promise<void>((resolve) => { holderEntered = resolve })

      const makeClient = (limiter: typeof workerA, tag: string) =>
        jibimoClient(
          { apiKey: "fixture-terminal-key", terminal: pgTerminal, returnUrl: "https://fixture.invalid/cb" },
          async (url) => {
            active++
            peak = Math.max(peak, active)
            try {
              const target = String(url)
              if (target.endsWith("/trx/holder")) {
                order.push(`${tag}:fallback-holder`)
                holderEntered()
                await holderBusy
                return Response.json({ tracking_id: "holder", amount, terminal_code: pgTerminal, status: 0, state_code: 0 })
              }
              if (target.endsWith("/v2/ipg/request")) {
                order.push(`${tag}:request`)
                return Response.json({ trx: "trx-req", link: "https://api.jibimo.com/v2/ipg/redirect/REQ", amount })
              }
              if (target.endsWith("/v2/ipg/verify")) {
                order.push(`${tag}:verify`)
                return Response.json({ tracking_id: "trx-v", amount, terminal_code: pgTerminal, status: 1, state_code: 100 })
              }
              if (target.endsWith("/trx/trx-cb")) {
                order.push(`${tag}:callback`)
                return Response.json({ tracking_id: "trx-cb", amount, terminal_code: pgTerminal, status: 0, state_code: 0 })
              }
              if (target.endsWith("/trx/trx-recheck")) {
                order.push(`${tag}:recheck`)
                return Response.json({ tracking_id: "trx-recheck", amount, terminal_code: pgTerminal, status: 0, state_code: 0 })
              }
              order.push(`${tag}:fallback-2`)
              return Response.json({ tracking_id: "trx-f2", amount, terminal_code: pgTerminal, status: 0, state_code: 0 })
            } finally {
              active--
            }
          },
          limiter,
        )

      const clientA = makeClient(workerA, "A")
      const clientB = makeClient(workerB, "B")
      const baseNow = Date.now()

      const holderPromise = clientA.inquire("holder", { priority: "fallback", purpose: "checkout", deadlineAt: new Date(baseNow + 20_000) })
      await holderStarted

      const pFallback2 = clientB.inquire("trx-f2", { priority: "fallback", purpose: "wallet_top_up", deadlineAt: new Date(baseNow + 10_000) })
      await wait(15)
      const pRequest = clientA.request(amount, { priority: "request", purpose: "wallet_top_up", deadlineAt: new Date(baseNow + 10_000) })
      const pRecheck = clientB.inquire("trx-recheck", { priority: "recheck", purpose: "admin_recheck", deadlineAt: new Date(baseNow + 15_000) })
      const pCallback = clientA.inquire("trx-cb", { priority: "callback", purpose: "checkout", deadlineAt: new Date(baseNow + 10_000) })
      const pVerify = clientB.verify("trx-v", { priority: "verify", purpose: "checkout", deadlineAt: new Date(baseNow + 5_000) })

      await wait(35)
      releaseHolder()
      await Promise.all([holderPromise, pFallback2, pRequest, pRecheck, pCallback, pVerify])

      expect(peak).toBe(1)
      expect(order[0]).toBe("A:fallback-holder")
      expect(order[1]).toBe("B:verify")
      expect(order[2]).toBe("A:callback")
      expect(order.slice(3, 5).sort()).toEqual(["A:request", "B:recheck"])
      expect(order[5]).toBe("B:fallback-2")

      // 2. J4 + J6: Verify window expires while waiting in the PostgreSQL queue -> unsent Verify suppressed, no extra slot.
      const j4Facts = legacyFacts()
      const cbAt = new Date(Date.now() - 30 * 60_000 + 250)
      const j4Attempt = await admissions.createCheckoutAdmissions({
        ...j4Facts.fields,
        gateway_expected_terminal: pgTerminal,
        customer_id: randomUUID(),
        cart_id: randomUUID(),
        method: "sep",
        status: "reserved",
        currency_code: "irr",
        amount,
        link_issued_at: j4Facts.issued,
        link_expires_at: new Date(j4Facts.issued.getTime() + 600_000),
        next_check_at: new Date(Date.now() - 1_000),
        callback_received_at: cbAt,
      })
      await admissions.claimSepTransaction({
        namespace: "live",
        gateway_transaction_id: j4Facts.trx,
        payable_link: j4Facts.fields.gateway_link,
        purpose: "checkout",
        attempt_id: j4Attempt.id,
      })

      let releaseJ4Blocker!: () => void
      const j4Blocker = new Promise<void>((resolve) => { releaseJ4Blocker = resolve })
      let j4BlockerEntered!: () => void
      const j4BlockerStarted = new Promise<void>((resolve) => { j4BlockerEntered = resolve })
      const j4VerifyTransport = jest.fn(async () => Response.json({
        tracking_id: j4Facts.trx, amount, terminal_code: pgTerminal, status: 1, state_code: 100,
      }))
      const j4VerifyDeadline = new Date(cbAt.getTime() + 30 * 60_000)
      const j4Client = jibimoClient(
        { apiKey: "fixture-terminal-key", terminal: pgTerminal, returnUrl: "https://fixture.invalid/cb" },
        j4VerifyTransport,
        workerB,
      )

      const j4Promise = reconcileSepPayment(app.container, j4Attempt.id, new Date(), {
        inquire: async () => {
          const blocker = workerA.run(
            { terminal: pgTerminal, operation: "inquire", priority: "fallback", purpose: "wallet_top_up", deadlineAt: new Date(Date.now() + 10_000) },
            async () => {
              j4BlockerEntered()
              await j4Blocker
            },
          )
          void blocker
          await j4BlockerStarted
          return { trx: j4Facts.trx, amount, terminal: pgTerminal, status: 0, state: 99 }
        },
        verify: (trx, _at, verifyBefore) => j4Client.verify(trx, {
          priority: "verify",
          purpose: "checkout",
          deadlineAt: verifyBefore ?? j4VerifyDeadline,
          beforeSend: () => Date.now() < (verifyBefore ?? j4VerifyDeadline).getTime(),
        }),
      }, () => new Date())

      await wait(320)
      releaseJ4Blocker()
      await j4Promise

      expect(j4VerifyTransport).not.toHaveBeenCalled()
      const j4After = await admissions.retrieveCheckoutAdmission(j4Attempt.id)
      expect(j4After).toMatchObject({
        status: "reserved",
        active: true,
        inquiry_slots_completed: 1,
      })
      expect(j4After.next_check_at).not.toBeNull()
      expect(j4After.reconciliation_state).toMatchObject({
        pending_slot: { slot_id: "ordinary:2", kind: "ordinary" },
      })
      await admissions.updateCheckoutAdmissions({ id: j4Attempt.id, active: false, status: "released", next_check_at: null })

      // 3. Cross-worker 429 + Retry-After backoff: throttled worker consumes 1 slot; locally deferred worker consumes 0 slots.
      const w429 = legacyFacts()
      const wallet429 = await topUps.createWalletTopUps({
        ...w429.fields,
        gateway_expected_terminal: pgTerminal,
        customer_id: randomUUID(),
        payment_reference: randomUUID(),
        gateway: "sep",
        status: "pending",
        currency_code: "irr",
        amount,
        issuance_state: "issued",
        active_unresolved: true,
        link_issued_at: w429.issued,
        link_expires_at: new Date(w429.issued.getTime() + 600_000),
        next_check_at: new Date(Date.now() - 1_000),
      })
      await admissions.claimSepTransaction({
        namespace: "live",
        gateway_transaction_id: w429.trx,
        payable_link: w429.fields.gateway_link,
        purpose: "wallet_top_up",
        attempt_id: wallet429.id,
      })

      const wallet429Transport = jest.fn(async () => new Response(null, { status: 429, headers: { "Retry-After": "8" } }))
      const wallet429Adapter = createLiveWalletSepAdapter(
        jibimoClient(
          { apiKey: "fixture-terminal-key", terminal: pgTerminal, returnUrl: "https://fixture.invalid/wcb" },
          wallet429Transport,
          workerA,
        ),
      )
      await reconcileWalletSepTopUp(app.container, wallet429.id, new Date(), wallet429Adapter, () => new Date())
      expect(wallet429Transport).toHaveBeenCalledTimes(1)
      const wallet429After = await topUps.retrieveWalletTopUp(wallet429.id)
      expect(wallet429After.inquiry_slots_completed).toBe(1)
      const [wallet429Call] = await topUps.listWalletTopUpGatewayCalls({ top_up_id: wallet429.id })
      expect(wallet429Call.observation).toMatchObject({ http_status: 429, retry_after_ms: 8_000 })

      const cDefer = legacyFacts()
      const checkoutDeferred = await admissions.createCheckoutAdmissions({
        ...cDefer.fields,
        gateway_expected_terminal: pgTerminal,
        customer_id: randomUUID(),
        cart_id: randomUUID(),
        method: "sep",
        status: "reserved",
        currency_code: "irr",
        amount,
        link_issued_at: cDefer.issued,
        link_expires_at: new Date(cDefer.issued.getTime() + 600_000),
        next_check_at: new Date(Date.now() - 1_000),
      })
      await admissions.claimSepTransaction({
        namespace: "live",
        gateway_transaction_id: cDefer.trx,
        payable_link: cDefer.fields.gateway_link,
        purpose: "checkout",
        attempt_id: checkoutDeferred.id,
      })

      const shortWaitWorkerB = createPostgresSepTerminalLimiter(pg, {
        maxConcurrency: 1,
        pollIntervalMs: 10,
        defaultWaitBudgetMs: 100,
      })
      const deferredTransport = jest.fn(async () => Response.json({
        tracking_id: cDefer.trx, amount, terminal_code: pgTerminal, status: 0, state_code: 0,
      }))
      const deferredGateway = jibimoClient(
        { apiKey: "fixture-terminal-key", terminal: pgTerminal, returnUrl: "https://fixture.invalid/cb" },
        deferredTransport,
        shortWaitWorkerB,
      )
      await reconcileSepPayment(app.container, checkoutDeferred.id, new Date(), {
        inquire: (current) => deferredGateway.inquire(current.gateway_transaction_id!, {
          priority: "fallback",
          purpose: "checkout",
          deadlineAt: current.next_check_at ?? new Date(),
        }),
        verify: (trx) => deferredGateway.verify(trx),
      }, () => new Date())

      expect(deferredTransport).not.toHaveBeenCalled()
      const deferredAfter = await admissions.retrieveCheckoutAdmission(checkoutDeferred.id)
      expect(deferredAfter).toMatchObject({
        status: "reserved",
        active: true,
        inquiry_slots_completed: 0,
        inquiry_slot_started_at: null,
      })
      expect(deferredAfter.next_check_at!.getTime()).toBeGreaterThan(Date.now() + 5_000)
      const [deferredCall] = await admissions.listSepGatewayCalls({ attempt_id: checkoutDeferred.id })
      expect(deferredCall.observation).toMatchObject({
        outcome: "deferred",
        defer_reason: "terminal_backoff",
        request_not_sent: true,
      })

      await topUps.updateWalletTopUps({ id: wallet429.id, active_unresolved: false, next_check_at: null })
      await admissions.updateCheckoutAdmissions({ id: checkoutDeferred.id, active: false, status: "released", next_check_at: null })
    } finally {
      await pg.raw("DELETE FROM sep_terminal_lease WHERE terminal_code = ?", [pgTerminal]).catch(() => undefined)
      await pg.raw("DELETE FROM sep_terminal_backoff WHERE terminal_code = ?", [pgTerminal]).catch(() => undefined)
    }
  })

  it("continues in-flight checkout and wallet settlement under paused admission with single order, exact capture, and single credit", async () => {
    const { container } = app
    const suffix = randomUUID()
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: { regions: [{ name: `SEP paused ${suffix}`, currency_code: "irr" }] },
    })
    await updateRegionsWorkflow(container).run({
      input: { selector: { id: region.id }, update: { payment_providers: [SEP_PROVIDER_ID] } },
    })
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({ name: `SEP paused ${suffix}` })
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: `SEP paused ${suffix}`, type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [channel.id] } })
    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `SEP paused loc ${suffix}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: [channel.id] } })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `SEP paused profile ${suffix}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({ name: `SEP paused set ${suffix}`, type: "shipping" })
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
          name: `SEP paused zone ${suffix}`,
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
        type: { label: "Manual", description: "Manual", code: `manual-${suffix}` },
        prices: [{ region_id: region.id, amount: 0 }],
        rules: [],
      }],
    })

    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email: `paused-${suffix}@example.test`,
      has_account: true,
    })
    const customerToken = generateJwtToken(
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `paused-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
    const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
    const walletAccount = await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })

    const cartService = container.resolve(Modules.CART)
    const createCart = async () => {
      const cart = await cartService.createCarts({
        customer_id: customer.id,
        email: customer.email,
        region_id: region.id,
        sales_channel_id: channel.id,
        currency_code: "irr",
        shipping_address: { address_1: "Test address", city: "Tehran", country_code: "ir" },
        items: [{ title: "SEP paused item", quantity: 1, unit_price: amount, requires_shipping: false }],
      })
      await cartService.addShippingMethods(cart.id, [{
        name: "Manual test shipping", shipping_option_id: shippingOption.id, amount: 0,
      }])
      return cart
    }

    const inFlightCart = await createCart()
    const blockedCart = await createCart()
    const quoteRes = await fetch(`${app.baseUrl}/store/carts/${inFlightCart.id}/refresh-pricing`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-publishable-api-key": key.token, Authorization: `Bearer ${customerToken}` },
      body: "{}",
    })
    expect(quoteRes.status).toBe(200)
    const { quote_revision } = await quoteRes.json() as { quote_revision: string }

    const oldCheckoutPaused = process.env.SEP_ADMISSION_PAUSED
    const oldWalletPaused = process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED
    try {
      process.env.SEP_ADMISSION_PAUSED = "false"
      process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED = "false"

      const checkoutStart = (await startSepWorkflow(container).run({
        input: { cart_id: inFlightCart.id, customer_id: customer.id, quote_revision },
      })).result
      expect(checkoutStart.status).toBe("ready")
      const admissions = checkoutAdmissions(container)
      const checkoutAttempt = await admissions.retrieveCheckoutAdmission(checkoutStart.result_id!)

      const walletKey = `paused_wtu_${randomUUID()}`
      const walletStart = (await initiateWalletTopUpWorkflow(container).run({
        input: { customer_id: customer.id, amount, method: "sep", idempotency_key: walletKey },
      })).result
      expect(walletStart.status).toBe(200)
      if (!walletStart.ok) throw new Error("Expected wallet initiation to succeed")
      const topUpId = walletStart.body.top_up.id
      const topUpTrx = walletStart.body.payment.trx!

      // Pause both flows after issuance; new admissions are rejected while in-flight payments still settle once.
      process.env.SEP_ADMISSION_PAUSED = "true"
      process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED = "true"

      const newCheckoutBlocked = await fetch(`${app.baseUrl}/store/carts/${blockedCart.id}/sep-payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-publishable-api-key": key.token, Authorization: `Bearer ${customerToken}` },
        body: JSON.stringify({ quote_revision }),
      })
      expect(newCheckoutBlocked.status).toBe(409)

      const newWalletBlocked = await fetch(`${app.baseUrl}/store/wallet/top-up/initiate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-publishable-api-key": key.token, Authorization: `Bearer ${customerToken}` },
        body: JSON.stringify({ amount, method: "sep", idempotency_key: `fresh_${randomUUID()}` }),
      })
      expect(newWalletBlocked.status).toBe(403)

      // Settle in-flight checkout payment under paused admission.
      const checkoutPay = await fetch(app.baseUrl + new URL(checkoutStart.payment_url!).pathname, {
        method: "POST",
        redirect: "manual",
      })
      expect(checkoutPay.status).toBe(303)
      await signalSep(container, checkoutAttempt.gateway_transaction_id!, true, new Date())
      await reconcileFixtureSep(container, checkoutAttempt.id, new Date())
      const settledCheckout = await admissions.retrieveCheckoutAdmission(checkoutAttempt.id)
      expect(settledCheckout).toMatchObject({ status: "applied", order_id: expect.any(String), active: false })

      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: orderLinks } = await query.graph({
        entity: "order_cart",
        fields: ["order_id"],
        filters: { cart_id: inFlightCart.id },
      })
      expect(orderLinks).toHaveLength(1)
      const payments = container.resolve(Modules.PAYMENT)
      const collection = await payments.retrievePaymentCollection(settledCheckout.payment_collection_id!, {
        relations: ["payments", "payments.captures"],
      })
      expect(collection.payments).toHaveLength(1)
      expect(collection.payments![0].captures).toHaveLength(1)
      expect(MathBN.convert(collection.payments![0].captures![0].amount).toNumber()).toBe(amount)
      const orderTx = await container.resolve(Modules.ORDER).listOrderTransactions({ order_id: settledCheckout.order_id! })
      expect(orderTx.filter((t) => t.reference === "capture")).toHaveLength(1)

      // Settle in-flight wallet top-up under paused admission.
      const walletPay = await fetch(`${app.baseUrl}/payment/wallet/sep/fixture/${topUpTrx}`, {
        method: "POST",
        redirect: "manual",
      })
      expect(walletPay.status).toBe(303)
      await signalWalletSepTopUp(container, topUpTrx, true, new Date())
      await reconcileFixtureWalletSep(container, topUpId, new Date())
      const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
      const settledTopUp = await topUps.retrieveWalletTopUp(topUpId)
      expect(settledTopUp).toMatchObject({
        status: "succeeded",
        issuance_state: "credited",
        active_unresolved: false,
        store_credit_transaction_id: expect.any(String),
      })
      const ledgerEntries = await storeCredit.listAccountTransactions({ account_id: walletAccount.id })
      expect(ledgerEntries).toHaveLength(1)
      expect(ledgerEntries[0]).toMatchObject({
        id: settledTopUp.store_credit_transaction_id,
        reference: "wallet_top_up",
        reference_id: topUpId,
      })
      expect(MathBN.convert(ledgerEntries[0].amount).toNumber()).toBe(amount)
    } finally {
      if (oldCheckoutPaused === undefined) delete process.env.SEP_ADMISSION_PAUSED
      else process.env.SEP_ADMISSION_PAUSED = oldCheckoutPaused
      if (oldWalletPaused === undefined) delete process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED
      else process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED = oldWalletPaused
    }
  })

})
