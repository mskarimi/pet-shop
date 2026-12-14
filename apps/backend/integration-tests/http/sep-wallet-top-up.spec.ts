import { execFile, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { createServer } from "node:net"
import { setTimeout as wait } from "node:timers/promises"
import { promisify } from "node:util"
import { generateJwtToken, MathBN, Modules } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"

import { runWalletSepReconciliation } from "../../src/jobs/reconcile-wallet-sep"
import { CHECKOUT_ADMISSION_MODULE } from "../../src/modules/checkout-admission"
import type CheckoutAdmissionService from "../../src/modules/checkout-admission/service"
import { isMockWalletTopUpEnabled } from "../../src/modules/payment-jibimo/config"
import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import { jibimoClient, SepGatewayError } from "../../src/modules/payment-sep/jibimo-client"
import { WALLET_TOP_UP_MODULE } from "../../src/modules/wallet-top-up"
import type WalletTopUpService from "../../src/modules/wallet-top-up/service"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { WALLET_TOP_UP_ADJUSTMENT_REFERENCE } from "../../src/workflows/wallet/discrepancy-review"
import {
  createLiveWalletSepAdapter,
  reconcileFixtureWalletSep,
  reconcileWalletSepTopUp,
  WALLET_SEP_RETRY_LIMIT,
  type WalletSepObservation,
} from "../../src/workflows/wallet/reconcile-sep-top-up"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(120_000)

const AMOUNT = 150_000
const execFileAsync = promisify(execFile)

describe("SEP wallet top-up end-to-end and discrepancy review", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let publishableKey: string
  let salesChannelId: string
  let regionId: string

  beforeAll(async () => {
    app = await startSepTestApp()
    const { container } = app
    const suffix = randomUUID()
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: { regions: [{ name: `WTU SEP ${suffix}`, currency_code: "irr" }] },
    })
    regionId = region.id
    await updateRegionsWorkflow(container).run({
      input: { selector: { id: regionId }, update: { payment_providers: [SEP_PROVIDER_ID] } },
    })
    const channel = await container
      .resolve(Modules.SALES_CHANNEL)
      .createSalesChannels({ name: `WTU SEP ${suffix}` })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: `WTU SEP ${suffix}`, type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: { id: key.id, add: [salesChannelId] },
    })
    publishableKey = key.token
  })

  afterAll(async () => {
    await app?.shutdown()
  })

  async function createCustomer() {
    const suffix = randomUUID()
    const customer = await app.container.resolve(Modules.CUSTOMER).createCustomers({
      email: `wtu-sep-${suffix}@example.test`,
      has_account: true,
    })
    const token = generateJwtToken(
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `wtu-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
    return { id: customer.id, token }
  }

  async function createAdminUser() {
    const suffix = randomUUID()
    const user = await app.container.resolve(Modules.USER).createUsers({
      email: `wtu-admin-${suffix}@example.test`,
    })
    const token = generateJwtToken(
      { actor_id: user.id, actor_type: "user", auth_identity_id: `wtu-admin-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
    return { id: user.id, token }
  }

  function storeFetch(path: string, token: string, init: RequestInit = {}) {
    return fetch(`${app.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": publishableKey,
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    })
  }

  function adminFetch(path: string, token: string, init: RequestInit = {}) {
    return fetch(`${app.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    })
  }

  function topUpService() {
    return app.container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  }

  function admissionService() {
    return app.container.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
  }

  function storeCreditService() {
    return app.container.resolve<IStoreCreditModuleService>("store_credit")
  }

  function assertSafeStoreProjection(topUp: Record<string, unknown>) {
    expect(topUp).not.toHaveProperty("gateway_link")
    expect(topUp).not.toHaveProperty("verification_metadata")
    expect(topUp).not.toHaveProperty("gateway_evidence")
    expect(topUp).not.toHaveProperty("issuance_claim_token")
    expect(topUp).not.toHaveProperty("issuance_claim_expires_at")
    expect(topUp).not.toHaveProperty("gateway_expected_terminal")
    expect(topUp).not.toHaveProperty("gateway_terminal_code")
  }

  it("enforces concurrent issuance, idempotency conflicts, safe projections, owner reads, and lost-response replay", async () => {
    const owner = await createCustomer()
    const other = await createCustomer()
    const key1 = `key_${randomUUID()}`
    const key2 = `key_${randomUUID()}`

    const meRes = await storeFetch("/store/customers/me/wallet", owner.token)
    expect(meRes.status).toBe(200)
    expect(meRes.headers.get("cache-control")).toBe("no-store")
    const meBody = await meRes.json()
    expect(meBody.top_up.methods).toEqual({
      sep: { enabled: true, eligible: true, min_amount: 10_000, max_amount: 1_000_000_000 },
      mock: { enabled: false },
    })

    // Out-of-bounds integer Rial amount rejected.
    const tooLow = await storeFetch("/store/wallet/top-up/initiate", owner.token, {
      method: "POST",
      body: JSON.stringify({ amount: 5_000, method: "sep", idempotency_key: `low_${randomUUID()}` }),
    })
    expect(tooLow.status).toBe(400)

    // Missing idempotency_key for SEP rejected.
    const missingKey = await storeFetch("/store/wallet/top-up/initiate", owner.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep" }),
    })
    expect(missingKey.status).toBe(400)

    // Concurrent submits (same key & different key) issue only ONE gateway link.
    const [r1, r2, r3] = await Promise.all([
      storeFetch("/store/wallet/top-up/initiate", owner.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: key1 }),
      }),
      storeFetch("/store/wallet/top-up/initiate", owner.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: key1 }),
      }),
      storeFetch("/store/wallet/top-up/initiate", owner.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: key2 }),
      }),
    ])
    expect([r1.status, r2.status, r3.status]).toEqual([200, 200, 200])
    const [b1, b2, b3] = await Promise.all([r1.json(), r2.json(), r3.json()])
    const attemptId = b1.top_up.id
    expect(b2.top_up.id).toBe(attemptId)
    expect(b3.top_up.id).toBe(attemptId)
    const links = [b1.payment.redirect_url, b2.payment.redirect_url, b3.payment.redirect_url].filter(Boolean)
    expect(links.length).toBeGreaterThanOrEqual(1)
    expect(new Set(links).size).toBe(1)
    assertSafeStoreProjection(b1.top_up)

    // Same key with different amount or method returns 409 without creating a link.
    const conflictAmount = await storeFetch("/store/wallet/top-up/initiate", owner.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT + 10_000, method: "sep", idempotency_key: key1 }),
    })
    expect(conflictAmount.status).toBe(409)

    const conflictMethod = await storeFetch("/store/wallet/top-up/initiate", owner.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "mock", idempotency_key: key1 }),
    })
    expect(conflictMethod.status).toBe(403)

    // Lost browser response replay with same key returns persisted link safely in fixture mode.
    const replay = await storeFetch("/store/wallet/top-up/initiate", owner.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: key1 }),
    })
    expect(replay.status).toBe(200)
    const replayBody = await replay.json()
    expect(replayBody.top_up.id).toBe(attemptId)
    expect(replayBody.payment.redirect_url).toBe(links[0])

    // Detail and history use safe projection and enforce ownership.
    const detailOwner = await storeFetch(`/store/wallet/top-up/${attemptId}`, owner.token)
    expect(detailOwner.status).toBe(200)
    expect(detailOwner.headers.get("cache-control")).toBe("no-store")
    assertSafeStoreProjection((await detailOwner.json()).top_up)

    const detailOther = await storeFetch(`/store/wallet/top-up/${attemptId}`, other.token)
    expect(detailOther.status).toBeGreaterThanOrEqual(403)

    const listOther = await storeFetch("/store/wallet/top-ups", other.token)
    expect(listOther.status).toBe(200)
    expect((await listOther.json()).top_ups).toHaveLength(0)

    const listOwner = await storeFetch("/store/wallet/top-ups", owner.token)
    expect(listOwner.status).toBe(200)
    const listOwnerBody = await listOwner.json()
    expect(listOwnerBody.top_ups).toHaveLength(1)
    assertSafeStoreProjection(listOwnerBody.top_ups[0])
  })

  it("handles recorded issuance failure inline, expired claim recovery, and stale worker fencing", async () => {
    const customer = await createCustomer()
    const admissions = admissionService()
    const topUps = topUpService()

    // 1. Recorded issuance failure (rejected before link/trx): inline 502, replay returns failure, fresh key allowed, no fallback to mock.
    const failKey = `fail_${randomUUID()}`
    const createFixtureSpy = jest
      .spyOn(admissions, "createSepGatewayFixtures")
      .mockRejectedValueOnce(new SepGatewayError("rejected", 403, "authentication", true, ["forbidden"]))

    try {
      const failRes = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: failKey }),
      })
      expect(failRes.status).toBe(502)
      const failBody = await failRes.json()
      expect(failBody.code).toBe("WALLET_TOP_UP_ISSUANCE_FAILED")
      expect(failBody.top_up.status).toBe("failed")
      expect(failBody.top_up.gateway).toBe("sep")
      assertSafeStoreProjection(failBody.top_up)

      const failReplay = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: failKey }),
      })
      expect(failReplay.status).toBe(502)
      expect((await failReplay.json()).top_up.id).toBe(failBody.top_up.id)
    } finally {
      createFixtureSpy.mockRestore()
    }

    // 2. Interrupted claim without durable trx/link: held until recovery closes it, then fresh key succeeds.
    const expiredAttempt = await topUps.createWalletTopUps({
      customer_id: customer.id,
      amount: AMOUNT,
      currency_code: "irr",
      gateway: "sep",
      status: "pending",
      payment_reference: `wtu_exp_${randomUUID()}`,
      idempotency_key: `exp_${randomUUID()}`,
      issuance_state: "claiming",
      issuance_claim_token: randomUUID(),
      issuance_claim_expires_at: new Date(Date.now() - 60_000),
      gateway_request_started_at: new Date(Date.now() - 60_000),
      next_check_at: new Date(Date.now() - 5_000),
      active_unresolved: true,
    })

    const heldFresh = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `fresh_${randomUUID()}` }),
    })
    expect(heldFresh.status).toBe(200)
    const heldBody = await heldFresh.json()
    expect(heldBody.top_up.id).toBe(expiredAttempt.id)
    expect(heldBody.payment.redirect_url).toBeNull()

    await runWalletSepReconciliation(app.container, new Date())
    let abandoned = await topUps.retrieveWalletTopUp(expiredAttempt.id)
    if (abandoned.issuance_state === "claiming") {
      await reconcileFixtureWalletSep(app.container, expiredAttempt.id, new Date())
      abandoned = await topUps.retrieveWalletTopUp(expiredAttempt.id)
    }
    expect(abandoned.issuance_state).toBe("abandoned_unknown")
    expect(abandoned.status).toBe("failed")
    expect(abandoned.active_unresolved).toBe(false)

    // 3. Stale worker fencing: simulate claim expiry/overtake during gateway request; stale worker cannot publish link/redirect.
    const staleKey = `stale_${randomUUID()}`
    const origCreateFixture = admissions.createSepGatewayFixtures.bind(admissions)
    const staleSpy = jest
      .spyOn(admissions, "createSepGatewayFixtures")
      .mockImplementation(async (data: unknown) => {
        const fixture: unknown = Array.isArray(data) ? data[0] : data
        if (
          !fixture ||
          typeof fixture !== "object" ||
          !("attempt_id" in fixture) ||
          typeof fixture.attempt_id !== "string"
        ) {
          throw new Error("Expected a SEP gateway fixture with an attempt ID")
        }
        // Expire the claim before returning from gateway!
        await topUps.updateWalletTopUps({
          id: fixture.attempt_id,
          issuance_claim_expires_at: new Date(Date.now() - 10_000),
        })
        return origCreateFixture(data)
      })

    try {
      const staleRes = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: staleKey }),
      })
      expect(staleRes.status).toBe(200)
      const staleBody = await staleRes.json()
      expect(staleBody.payment.redirect_url).toBeNull()
      expect(staleBody.payment.trx).toBeNull()
      const stored = await topUps.retrieveWalletTopUp(staleBody.top_up.id)
      expect(stored.gateway_link).toBeNull()
      expect(stored.issuance_state).toBe("claiming")
    } finally {
      staleSpy.mockRestore()
    }
  })

  it("passes the 3-step persisted-link regression acceptance and enforces one credit across replays and crashes", async () => {
    const customer = await createCustomer()
    const topUps = topUpService()
    const admissions = admissionService()
    const storeCredit = storeCreditService()
    const key1 = `plink1_${randomUUID()}`

    const initRes = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: key1 }),
    })
    expect(initRes.status).toBe(200)
    const { top_up: created, payment } = await initRes.json()
    const trx = payment.trx as string
    expect(trx).toMatch(/^sepfx_/)

    // Pay via fixture gateway route -> redirects to /payment/wallet/sep/callback -> redirects to /payment-result?type=wallet_top_up&top_up_id=...
    const payPost = await fetch(`${app.baseUrl}/payment/wallet/sep/fixture/${trx}`, {
      method: "POST",
      redirect: "manual",
    })
    expect(payPost.status).toBe(303)
    const cbLocation = payPost.headers.get("location")!
    expect(cbLocation).toContain(`/payment/wallet/sep/callback?trx=${trx}`)

    // Wrong-purpose callback: wallet trx to checkout callback returns 404.
    const wrongCheckoutCb = await fetch(`${app.baseUrl}/payment/gateways/sep/callback?trx=${trx}`, {
      redirect: "manual",
    })
    expect(wrongCheckoutCb.status).toBe(404)

    // Cross-purpose claim conflict rejected.
    await expect(
      admissions.claimSepTransaction({
        namespace: "fixture",
        gateway_transaction_id: trx,
        purpose: "checkout",
        attempt_id: "ckad_conflict",
      }),
    ).rejects.toThrow()

    // Step 1: Interrupt settlement BEFORE wallet credit (simulate creditAccounts failure after verification persists).
    const origCreditAccounts = storeCredit.creditAccounts.bind(storeCredit)
    const failBeforeCredit = jest
      .spyOn(storeCredit, "creditAccounts")
      .mockRejectedValueOnce(new Error("crash before wallet credit"))

    try {
      const cb1 = await fetch(`${app.baseUrl}${cbLocation}`, { redirect: "manual" })
      expect(cb1.status).toBe(302)
      const redirectUrl = new URL(cb1.headers.get("location")!)
      expect(redirectUrl.searchParams.get("type")).toBe("wallet_top_up")
      expect(redirectUrl.searchParams.get("top_up_id")).toBe(created.id)

      await expect(reconcileFixtureWalletSep(app.container, created.id, new Date())).rejects.toThrow(
        "وضعیت واریز به کیف پول نیازمند بررسی است.",
      )
    } finally {
      failBeforeCredit.mockRestore()
    }

    const afterStep1 = await topUps.retrieveWalletTopUp(created.id)
    expect(afterStep1.issuance_state).toBe("verified")
    expect(afterStep1.status).toBe("processing")
    expect(afterStep1.store_credit_transaction_id).toBeNull()

    // Replay original key AND submit fresh key while verified & awaiting credit -> both return pending settlement without redirect.
    for (const k of [key1, `fresh_step1_${randomUUID()}`]) {
      const res = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: k }),
      })
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.top_up.id).toBe(created.id)
      expect(body.top_up.status).toBe("processing")
      expect(body.payment.redirect_url).toBeNull()
    }

    // Step 2: Commit credit and interrupt finalization (updateWalletTopUps throws when setting status=succeeded).
    const origUpdate = topUps.updateWalletTopUps.bind(topUps)
    const failAfterCredit = jest
      .spyOn(topUps, "updateWalletTopUps")
      .mockImplementation(async (data, context) => {
        if (!Array.isArray(data) && "status" in data && data.status === "succeeded") {
          throw new Error("crash after ledger credit")
        }
        return origUpdate(data as Parameters<typeof origUpdate>[0], context)
      })

    try {
      await expect(
        reconcileFixtureWalletSep(app.container, created.id, new Date(Date.now() + 65_000)),
      ).rejects.toThrow("crash after ledger credit")
    } finally {
      failAfterCredit.mockRestore()
    }

    // Verify credit committed in loyalty ledger while top_up is still processing.
    const [walletAfterCrash] = await storeCredit.listStoreCreditAccounts({
      customer_id: customer.id,
      currency_code: "irr",
    })
    const entriesAfterCrash = await storeCredit.listAccountTransactions({
      account_id: walletAfterCrash.id,
    })
    expect(entriesAfterCrash).toHaveLength(1)
    const committedTxId = entriesAfterCrash[0].id

    // Resume via callback replays + concurrent reconciliation workers -> recovers original credit ID, 1 credit total.
    await Promise.all([
      fetch(`${app.baseUrl}${cbLocation}`, { redirect: "manual" }),
      reconcileFixtureWalletSep(app.container, created.id, new Date(Date.now() + 130_000)),
      reconcileFixtureWalletSep(app.container, created.id, new Date(Date.now() + 130_000)),
    ])

    const settled = await topUps.retrieveWalletTopUp(created.id)
    expect(settled.status).toBe("succeeded")
    expect(settled.issuance_state).toBe("credited")
    expect(settled.store_credit_account_id).toBe(walletAfterCrash.id)
    expect(settled.store_credit_transaction_id).toBe(committedTxId)
    expect(MathBN.convert(settled.verified_amount ?? 0).toNumber()).toBe(AMOUNT)

    const entriesSettled = await storeCredit.listAccountTransactions({
      account_id: walletAfterCrash.id,
    })
    expect(entriesSettled).toHaveLength(1)
    expect(Number((await storeCredit.retrieveAccountStats({ account_id: walletAfterCrash.id })).balance)).toBe(
      AMOUNT,
    )

    // Replaying key1 after credit returns original success without redirect.
    const replayCredited = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: key1 }),
    })
    expect(replayCredited.status).toBe(200)
    const replayCreditedBody = await replayCredited.json()
    expect(replayCreditedBody.top_up.status).toBe("succeeded")
    expect(replayCreditedBody.payment.redirect_url).toBeNull()

    // Step 3: After gateway confirms prior link is no longer payable (closed_at set), fresh key creates an independent attempt.
    await admissions.updateSepGatewayFixtures({ id: trx, closed_at: new Date() })
    const key2 = `plink2_${randomUUID()}`
    const nextRes = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: key2 }),
    })
    expect(nextRes.status).toBe(200)
    const nextBody = await nextRes.json()
    expect(nextBody.top_up.id).not.toBe(created.id)
    expect(nextBody.payment.redirect_url).toBeTruthy()
    expect((await topUps.retrieveWalletTopUp(created.id)).store_credit_transaction_id).toBe(committedTxId)
  })

  it("rejects checkout trx on wallet callback and supports all customers, pause and production mock denial", async () => {
    const customer = await createCustomer()
    const secondCustomer = await createCustomer()
    const admissions = admissionService()

    // Create a checkout-owned fixture trx and verify wallet callback returns 404.
    const checkoutClaimTrx = `sepfx_${randomUUID().replace(/-/g, "").slice(0, 12)}`
    await admissions.claimSepTransaction({
      namespace: "fixture",
      gateway_transaction_id: checkoutClaimTrx,
      purpose: "checkout",
      attempt_id: `ckad_${randomUUID()}`,
    })
    const wrongWalletCb = await fetch(`${app.baseUrl}/payment/wallet/sep/callback?trx=${checkoutClaimTrx}`, {
      redirect: "manual",
    })
    expect(wrongWalletCb.status).toBe(404)

    // Unknown trx rejected.
    const unknownCb = await fetch(`${app.baseUrl}/payment/wallet/sep/callback?trx=sepfx_UNKNOWN999`, {
      redirect: "manual",
    })
    expect(unknownCb.status).toBe(404)

    const oldPaused = process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED
    try {
      const firstInit = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `first_${randomUUID()}` }),
      })
      expect(firstInit.status).toBe(200)

      const key = `allow_${randomUUID()}`
      const okInit = await storeFetch("/store/wallet/top-up/initiate", secondCustomer.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: key }),
      })
      expect(okInit.status).toBe(200)
      const { top_up: secondTopUp, payment: secondPayment } = await okInit.json()
      expect(secondPayment.redirect_url).toBeTruthy()

      // Pausing admission suppresses payable redirect on replay while keeping bound callback/reconciliation working.
      process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED = "true"
      const pausedReplay = await storeFetch("/store/wallet/top-up/initiate", secondCustomer.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: key }),
      })
      expect(pausedReplay.status).toBe(200)
      expect((await pausedReplay.json()).payment.redirect_url).toBeNull()

      await fetch(`${app.baseUrl}/payment/wallet/sep/fixture/${secondPayment.trx}`, {
        method: "POST",
        redirect: "manual",
      })
      await reconcileFixtureWalletSep(app.container, secondTopUp.id, new Date())
      expect((await topUpService().retrieveWalletTopUp(secondTopUp.id)).status).toBe("succeeded")
    } finally {
      if (oldPaused === undefined) delete process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED
      else process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED = oldPaused
    }

    // Legacy mock works in test mode with PAYMENT_PROVIDER_MODE=mock, and is denied in production.
    const oldNodeEnv = process.env.NODE_ENV
    const oldPaymentMode = process.env.PAYMENT_PROVIDER_MODE
    try {
      process.env.PAYMENT_PROVIDER_MODE = "mock"
      expect(isMockWalletTopUpEnabled()).toBe(true)
      const mockInit = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
        method: "POST",
        body: JSON.stringify({ amount: 25_000 }),
      })
      expect(mockInit.status).toBe(200)
      const mockBody = await mockInit.json()
      expect(mockBody.top_up.gateway).toBe("jibimo")

      const mockCb = await fetch(
        `${app.baseUrl}/payment/wallet/jibimo/callback?trx=${mockBody.payment.trx}&reference=${mockBody.top_up.payment_reference}&mock_status=success`,
        { redirect: "manual" },
      )
      expect(mockCb.status).toBe(302)
      const mockRedirect = new URL(mockCb.headers.get("location")!)
      expect(mockRedirect.origin).toBe("http://127.0.0.1:8000")
      expect(mockRedirect.pathname).toBe("/payment-result")
      expect(mockRedirect.searchParams.get("type")).toBe("wallet_top_up")
      expect(mockRedirect.searchParams.get("status")).toBe("success")

      // Production boundary denial for mock initiation & callback.
      process.env.NODE_ENV = "production"
      expect(isMockWalletTopUpEnabled()).toBe(false)
      const prodMockInit = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
        method: "POST",
        body: JSON.stringify({ amount: 25_000, method: "mock" }),
      })
      expect(prodMockInit.status).toBe(403)

      const prodMockCb = await fetch(
        `${app.baseUrl}/payment/wallet/jibimo/callback?trx=mock_jibimo_trx_1&mock_status=success`,
        { redirect: "manual" },
      )
      expect(prodMockCb.status).toBe(404)
    } finally {
      process.env.NODE_ENV = oldNodeEnv
      process.env.PAYMENT_PROVIDER_MODE = oldPaymentMode
    }
  })

  it("handles exhausted unpaid polls with one extra callback-driven check and terminal unpaid closure", async () => {
    const customer = await createCustomer()
    const topUps = topUpService()
    const admissions = admissionService()

    const init = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `unpaid_${randomUUID()}` }),
    })
    const { top_up: topUp, payment } = await init.json()
    const trx = payment.trx as string

    // Drive up to retry limit while unpaid -> stops polling at WALLET_SEP_RETRY_LIMIT.
    let clock = new Date()
    for (let i = 0; i < WALLET_SEP_RETRY_LIMIT; i++) {
      await reconcileFixtureWalletSep(app.container, topUp.id, clock)
      clock = new Date(clock.getTime() + 65_000)
    }
    const exhausted = await topUps.retrieveWalletTopUp(topUp.id)
    expect(exhausted.gateway_retry_count).toBe(WALLET_SEP_RETRY_LIMIT)
    expect(exhausted.unpaid_poll_observed).toBe(true)
    expect(exhausted.next_check_at).toBeNull()

    // Customer pays and returns via callback -> gets one extra callback-driven check and succeeds!
    await fetch(`${app.baseUrl}/payment/wallet/sep/fixture/${trx}`, { method: "POST", redirect: "manual" })
    const cb = await fetch(`${app.baseUrl}/payment/wallet/sep/callback?trx=${trx}`, { redirect: "manual" })
    expect(cb.status).toBe(302)
    await reconcileFixtureWalletSep(app.container, topUp.id, clock)
    expect((await topUps.retrieveWalletTopUp(topUp.id)).status).toBe("succeeded")

    // Separate attempt closed unpaid -> marks terminal_unpaid (failed).
    await admissions.updateSepGatewayFixtures({ id: trx, closed_at: new Date() })
    const closedInit = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `closed_${randomUUID()}` }),
    })
    const { top_up: closedTopUp, payment: closedPayment } = await closedInit.json()
    await admissions.updateSepGatewayFixtures({ id: closedPayment.trx, closed_at: new Date(Date.now() - 1000) })
    await reconcileFixtureWalletSep(app.container, closedTopUp.id, new Date())
    const terminal = await topUps.retrieveWalletTopUp(closedTopUp.id)
    expect(terminal.status).toBe("failed")
    expect(terminal.issuance_state).toBe("terminal_unpaid")
  })

  it("enforces wallet-specific manual discrepancy authorization, idempotent credit/debit/no-adjustment, insufficient balance, and crash recovery", async () => {
    const customer = await createCustomer()
    const shipmentOperator = await createAdminUser()
    const walletOperator = await createAdminUser()
    const topUps = topUpService()
    const storeCredit = storeCreditService()

    const oldSepOps = process.env.SEP_EVIDENCE_OPERATOR_IDS
    const oldWalletOps = process.env.WALLET_ADJUSTMENT_OPERATOR_IDS
    process.env.SEP_EVIDENCE_OPERATOR_IDS = shipmentOperator.id
    process.env.WALLET_ADJUSTMENT_OPERATOR_IDS = walletOperator.id

    try {
      // Seed a succeeded SEP top-up with 100,000 IRR credit.
      const init = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
        method: "POST",
        body: JSON.stringify({ amount: 100_000, method: "sep", idempotency_key: `adj_${randomUUID()}` }),
      })
      const { top_up: topUp, payment } = await init.json()
      await fetch(`${app.baseUrl}/payment/wallet/sep/fixture/${payment.trx}`, { method: "POST", redirect: "manual" })
      await reconcileFixtureWalletSep(app.container, topUp.id, new Date())

      const settled = await topUps.retrieveWalletTopUp(topUp.id)
      const originalCreditId = settled.store_credit_transaction_id!
      expect(settled.status).toBe("succeeded")

      // Unauthorized operator (even with SEP_EVIDENCE_OPERATOR_IDS) gets 403 and can_adjust=false.
      const listUnauth = await adminFetch(`/admin/wallet-top-ups?q=${topUp.id}`, shipmentOperator.token)
      expect(listUnauth.status).toBe(200)
      expect((await listUnauth.json()).can_adjust).toBe(false)

      const unauthOpen = await adminFetch(`/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews`, shipmentOperator.token, {
        method: "POST",
        body: JSON.stringify({ discrepancy_key: "mismatch_1", source: "bank_statement", summary: "Check" }),
      })
      expect(unauthOpen.status).toBe(403)

      // Authorized operator opens discrepancy review (repeated key deduplicates).
      const open1 = await adminFetch(`/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews`, walletOperator.token, {
        method: "POST",
        body: JSON.stringify({ discrepancy_key: "mismatch_1", source: "bank_statement", summary: "Test mismatch" }),
      })
      expect(open1.status).toBe(200)
      const review1 = (await open1.json()).review

      const openDup = await adminFetch(`/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews`, walletOperator.token, {
        method: "POST",
        body: JSON.stringify({ discrepancy_key: "mismatch_1", source: "bank_statement", summary: "Test mismatch" }),
      })
      expect(openDup.status).toBe(200)
      expect((await openDup.json()).review.id).toBe(review1.id)

      // No-adjustment resolution closes without changing wallet balance or original credit.
      const resolveNone = await adminFetch(
        `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review1.id}/resolve`,
        walletOperator.token,
        {
          method: "POST",
          body: JSON.stringify({
            decision_type: "no_adjustment",
            reason: "Verified bank statement matches original credit",
            evidence_reference: "BANK-REF-001",
          }),
        },
      )
      expect(resolveNone.status).toBe(200)
      expect((await resolveNone.json()).review.status).toBe("resolved_no_adjustment")

      // Identical replay -> 200; conflicting decision -> 409.
      const replayNone = await adminFetch(
        `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review1.id}/resolve`,
        walletOperator.token,
        {
          method: "POST",
          body: JSON.stringify({
            decision_type: "no_adjustment",
            reason: "Verified bank statement matches original credit",
            evidence_reference: "BANK-REF-001",
          }),
        },
      )
      expect(replayNone.status).toBe(200)
      expect((await replayNone.json()).replayed).toBe(true)

      const conflictNone = await adminFetch(
        `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review1.id}/resolve`,
        walletOperator.token,
        {
          method: "POST",
          body: JSON.stringify({
            decision_type: "credit",
            amount: 10_000,
            reason: "Changed mind",
            evidence_reference: "BANK-REF-002",
          }),
        },
      )
      expect(conflictNone.status).toBe(409)

      // Open a second review for debit > balance (150,000 vs 100,000 balance) -> 409, insufficient_balance, NO partial debit!
      const open2 = await adminFetch(`/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews`, walletOperator.token, {
        method: "POST",
        body: JSON.stringify({ discrepancy_key: "overcredit_1", source: "bank_statement", summary: "Over-credited" }),
      })
      const review2 = (await open2.json()).review

      const debitTooHigh = await adminFetch(
        `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review2.id}/resolve`,
        walletOperator.token,
        {
          method: "POST",
          body: JSON.stringify({
            decision_type: "debit",
            amount: 150_000,
            reason: "Reverse excess credit",
            evidence_reference: "BANK-REV-150",
          }),
        },
      )
      expect(debitTooHigh.status).toBe(409)
      expect(Number((await storeCredit.retrieveAccountStats({ account_id: settled.store_credit_account_id! })).balance)).toBe(
        100_000,
      )
      const insufficientRev = await topUps.retrieveWalletTopUpDiscrepancyReview(review2.id)
      expect(insufficientRev.status).toBe("insufficient_balance")
      expect(MathBN.convert(insufficientRev.approved_amount ?? 0).toNumber()).toBe(150_000)
      const preservedDecisionId = insufficientRev.decision_id!

      // Credit 50,000 IRR so balance reaches 150,000 IRR, then simulate crash after debit commits!
      await storeCredit.creditAccounts([{
        account_id: settled.store_credit_account_id!,
        amount: 50_000,
        reference: "test_seed",
        reference_id: randomUUID(),
      }])

      const origUpdateRev = topUps.updateWalletTopUpDiscrepancyReviews.bind(topUps)
      const crashAfterDebit = jest
        .spyOn(topUps, "updateWalletTopUpDiscrepancyReviews")
        .mockImplementation(async (data, context) => {
          if (!Array.isArray(data) && "status" in data && data.status === "resolved_adjusted") {
            throw new Error("crash after adjustment ledger debit")
          }
          return origUpdateRev(data as Parameters<typeof origUpdateRev>[0], context)
        })

      try {
        const crashed = await adminFetch(
          `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review2.id}/resolve`,
          walletOperator.token,
          {
            method: "POST",
            body: JSON.stringify({
              decision_type: "debit",
              amount: 150_000,
              reason: "Reverse excess credit",
              evidence_reference: "BANK-REV-150",
            }),
          },
        )
        expect(crashed.status).toBeGreaterThanOrEqual(400)
      } finally {
        crashAfterDebit.mockRestore()
      }

      // Retry same debit -> recovers exact ledger debit without double-debiting!
      const [recoveredRes, replayRes] = await Promise.all([
        adminFetch(
          `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review2.id}/resolve`,
          walletOperator.token,
          {
            method: "POST",
            body: JSON.stringify({
              decision_type: "debit",
              amount: 150_000,
              reason: "Reverse excess credit",
              evidence_reference: "BANK-REV-150",
            }),
          },
        ),
        adminFetch(
          `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review2.id}/resolve`,
          walletOperator.token,
          {
            method: "POST",
            body: JSON.stringify({
              decision_type: "debit",
              amount: 150_000,
              reason: "Reverse excess credit",
              evidence_reference: "BANK-REV-150",
            }),
          },
        ),
      ])
      expect(recoveredRes.status).toBe(200)
      expect(replayRes.status).toBe(200)
      const resolvedRev = await topUps.retrieveWalletTopUpDiscrepancyReview(review2.id)
      expect(resolvedRev.status).toBe("resolved_adjusted")
      expect(resolvedRev.decision_id).toBe(preservedDecisionId)
      expect(resolvedRev.store_credit_transaction_id).toMatch(/^sc_trx_/)

      // Open a third review for credit adjustment (+20,000 IRR).
      const open3 = await adminFetch(`/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews`, walletOperator.token, {
        method: "POST",
        body: JSON.stringify({ discrepancy_key: "undercredit_1", source: "bank_statement", summary: "Short credit" }),
      })
      const review3 = (await open3.json()).review
      const creditRes = await adminFetch(
        `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review3.id}/resolve`,
        walletOperator.token,
        {
          method: "POST",
          body: JSON.stringify({
            decision_type: "credit",
            amount: 20_000,
            reason: "Credit missing difference",
            evidence_reference: "BANK-CR-20",
          }),
        },
      )
      expect(creditRes.status).toBe(200)

      // Original top-up credit is completely preserved and separate from adjustment entries.
      const finalTopUp = await topUps.retrieveWalletTopUp(topUp.id)
      expect(finalTopUp.store_credit_transaction_id).toBe(originalCreditId)
      expect(Number((await storeCredit.retrieveAccountStats({ account_id: settled.store_credit_account_id! })).balance)).toBe(
        20_000,
      )
      const txs = await storeCredit.listAccountTransactions({ account_id: settled.store_credit_account_id! })
      const adjustmentTxs = txs.filter((tx) => tx.reference === WALLET_TOP_UP_ADJUSTMENT_REFERENCE)
      expect(adjustmentTxs).toHaveLength(2)
    } finally {
      if (oldSepOps === undefined) delete process.env.SEP_EVIDENCE_OPERATOR_IDS
      else process.env.SEP_EVIDENCE_OPERATOR_IDS = oldSepOps
      if (oldWalletOps === undefined) delete process.env.WALLET_ADJUSTMENT_OPERATOR_IDS
      else process.env.WALLET_ADJUSTMENT_OPERATOR_IDS = oldWalletOps
    }
  })

  it("enforces live-adapter link closure correlation, observation persistence, and two sequential top-ups for one customer", async () => {
    const customer = await createCustomer()
    const topUps = topUpService()
    const admissions = admissionService()
    const storeCredit = storeCreditService()

    // Part A: Live-adapter contract test with representative Jibimo HTTP responses.
    const liveTrx = `live_${randomUUID().replace(/-/g, "").slice(0, 16)}`
    const liveAttempt = await topUps.createWalletTopUps({
      customer_id: customer.id,
      amount: AMOUNT,
      currency_code: "irr",
      gateway: "sep",
      status: "pending",
      payment_reference: `wtu_live_${randomUUID()}`,
      idempotency_key: `live_key_${randomUUID()}`,
      issuance_state: "issued",
      gateway_expected_terminal: "123456",
      gateway_transaction_id: liveTrx,
      gateway_link: `https://api.jibimo.com/v2/ipg/redirect/${liveTrx}`,
      gateway_request_started_at: new Date(),
      next_check_at: new Date(Date.now() - 1_000),
      active_unresolved: true,
    })
    await admissions.claimSepTransaction({
      namespace: "live",
      gateway_transaction_id: liveTrx,
      purpose: "wallet_top_up",
      attempt_id: liveAttempt.id,
    })

    const liveGatewayConfig = {
      apiKey: "live-contract-test-key",
      terminal: "123456",
      returnUrl: "https://shop.example/api/commerce/payment/wallet/sep/callback",
    }
    const confirmedTransport = jest.fn(async () =>
      Response.json({
        tracking_id: liveTrx,
        amount: AMOUNT,
        status: 1,
        state_code: 100,
        terminal_code: "123456",
      }),
    )
    const liveAdapter = createLiveWalletSepAdapter(jibimoClient(liveGatewayConfig, confirmedTransport))

    const t0 = new Date()
    await reconcileWalletSepTopUp(app.container, liveAttempt.id, t0, liveAdapter)

    const creditedLive = await topUps.retrieveWalletTopUp(liveAttempt.id)
    expect(creditedLive.status).toBe("succeeded")
    expect(creditedLive.issuance_state).toBe("credited")
    expect(creditedLive.store_credit_transaction_id).toMatch(/^sc_trx_/)
    // Confirmed live payment must NOT auto-close the link without verified closure evidence.
    expect(creditedLive.link_closed_at).toBeNull()
    expect(creditedLive.active_unresolved).toBe(true)

    // Subsequent live inquiry (state 101, omitted terminal) persists observation and stays held.
    const t1 = new Date(t0.getTime() + 65_000)
    const postCreditTransport = jest.fn(async () =>
      Response.json({
        tracking_id: liveTrx,
        amount: AMOUNT,
        status: 1,
        state_code: 101,
        terminal_code: null,
      }),
    )
    await reconcileWalletSepTopUp(
      app.container,
      liveAttempt.id,
      t1,
      createLiveWalletSepAdapter(jibimoClient(liveGatewayConfig, postCreditTransport)),
    )
    const afterPostCredit = await topUps.retrieveWalletTopUp(liveAttempt.id)
    expect(afterPostCredit.link_closed_at).toBeNull()
    expect(afterPostCredit.active_unresolved).toBe(true)

    // Mismatched closure observations (wrong trx, wrong amount, wrong terminal) & missing/error keep held.
    const badObservations: Array<() => Promise<WalletSepObservation | null>> = [
      async () => ({ trx: "wrong_trx", amount: AMOUNT, status: 1, state: 101, terminal: "123456", original_request_closed: true }),
      async () => ({ trx: liveTrx, amount: AMOUNT + 10_000, status: 1, state: 101, terminal: "123456", original_request_closed: true }),
      async () => ({ trx: liveTrx, amount: AMOUNT, status: 1, state: 101, terminal: "999999", original_request_closed: true }),
      async () => null,
      async () => { throw new SepGatewayError("unknown", 503, "temporary_outage") },
    ]
    let clock = new Date(t1.getTime() + 65_000)
    for (const inquire of badObservations) {
      await reconcileWalletSepTopUp(app.container, liveAttempt.id, clock, {
        inquire,
        verify: async () => null,
      })
      const stillHeld = await topUps.retrieveWalletTopUp(liveAttempt.id)
      expect(stillHeld.link_closed_at).toBeNull()
      expect(stillHeld.active_unresolved).toBe(true)
      clock = new Date(clock.getTime() + 65_000)
    }

    // Correlated closure observation persists before releasing active_unresolved.
    await reconcileWalletSepTopUp(app.container, liveAttempt.id, clock, {
      inquire: async () => ({
        trx: liveTrx,
        amount: AMOUNT,
        status: 1,
        state: 101,
        terminal: "123456",
        original_request_closed: true,
      }),
      verify: async () => null,
    })
    const releasedLive = await topUps.retrieveWalletTopUp(liveAttempt.id)
    expect(releasedLive.link_closed_at).not.toBeNull()
    expect(releasedLive.active_unresolved).toBe(false)
    expect(releasedLive.next_check_at).toBeNull()

    const liveCalls = await topUps.listWalletTopUpGatewayCalls(
      { top_up_id: liveAttempt.id },
      { order: { requested_at: "ASC", id: "ASC" } },
    )
    expect(liveCalls.length).toBeGreaterThanOrEqual(8)
    const lastCall = liveCalls[liveCalls.length - 1]
    expect(lastCall.completed_at).not.toBeNull()
    expect(lastCall.observation).toMatchObject({
      operation: "inquire",
      trx: liveTrx,
      amount: AMOUNT,
      terminal: "123456",
      correlation_matched: true,
      original_request_closed: true,
    })

    // Part B: Two sequential top-ups for a fresh customer: 1 credit per attempt, no redirect on replay.
    const seqCustomer = await createCustomer()
    const seqKey1 = `seq1_${randomUUID()}`
    const seqKey2 = `seq2_${randomUUID()}`
    const amount1 = 150_000
    const amount2 = 200_000

    const init1 = await storeFetch("/store/wallet/top-up/initiate", seqCustomer.token, {
      method: "POST",
      body: JSON.stringify({ amount: amount1, method: "sep", idempotency_key: seqKey1 }),
    })
    expect(init1.status).toBe(200)
    const body1 = await init1.json()
    expect(body1.payment.redirect_url).toBeTruthy()

    await fetch(`${app.baseUrl}/payment/wallet/sep/fixture/${body1.payment.trx}`, {
      method: "POST",
      redirect: "manual",
    })
    await fetch(`${app.baseUrl}/payment/wallet/sep/callback?trx=${body1.payment.trx}`, {
      redirect: "manual",
    })
    await reconcileFixtureWalletSep(app.container, body1.top_up.id, new Date())

    const settled1 = await topUps.retrieveWalletTopUp(body1.top_up.id)
    expect(settled1.status).toBe("succeeded")
    expect(settled1.active_unresolved).toBe(true)
    const tx1 = settled1.store_credit_transaction_id!

    // Replay of first successful attempt returns no redirect.
    const replay1 = await storeFetch("/store/wallet/top-up/initiate", seqCustomer.token, {
      method: "POST",
      body: JSON.stringify({ amount: amount1, method: "sep", idempotency_key: seqKey1 }),
    })
    expect(replay1.status).toBe(200)
    const replay1Body = await replay1.json()
    expect(replay1Body.top_up.id).toBe(body1.top_up.id)
    expect(replay1Body.payment.redirect_url).toBeNull()

    // Fresh request while first attempt's link is not yet proven closed stays held.
    const heldSeq2 = await storeFetch("/store/wallet/top-up/initiate", seqCustomer.token, {
      method: "POST",
      body: JSON.stringify({ amount: amount2, method: "sep", idempotency_key: seqKey2 }),
    })
    expect(heldSeq2.status).toBe(200)
    const heldSeq2Body = await heldSeq2.json()
    expect(heldSeq2Body.top_up.id).toBe(body1.top_up.id)
    expect(heldSeq2Body.payment.redirect_url).toBeNull()

    // Mismatched closure observation cannot release attempt 1.
    await reconcileWalletSepTopUp(app.container, body1.top_up.id, new Date(Date.now() + 65_000), {
      inquire: async () => ({
        trx: body1.payment.trx,
        amount: amount1 + 50_000,
        status: 1,
        state: 100,
        terminal: null,
        original_request_closed: true,
      }),
      verify: async () => null,
    })
    expect((await topUps.retrieveWalletTopUp(body1.top_up.id)).active_unresolved).toBe(true)

    // Mark fixture closed and run reconciliation -> persists observation and releases attempt 1.
    await admissions.updateSepGatewayFixtures({
      id: body1.payment.trx,
      closed_at: new Date(Date.now() - 1_000),
    })
    await reconcileFixtureWalletSep(app.container, body1.top_up.id, new Date(Date.now() + 130_000))
    const closed1 = await topUps.retrieveWalletTopUp(body1.top_up.id)
    expect(closed1.active_unresolved).toBe(false)
    expect(closed1.link_closed_at).not.toBeNull()
    const attempt1Calls = await topUps.listWalletTopUpGatewayCalls({ top_up_id: body1.top_up.id })
    expect(attempt1Calls.some((c) => c.observation?.original_request_closed === true && c.observation?.correlation_matched === true)).toBe(true)

    // Second top-up now succeeds with its own attempt and ledger credit.
    const init2 = await storeFetch("/store/wallet/top-up/initiate", seqCustomer.token, {
      method: "POST",
      body: JSON.stringify({ amount: amount2, method: "sep", idempotency_key: seqKey2 }),
    })
    expect(init2.status).toBe(200)
    const body2 = await init2.json()
    expect(body2.top_up.id).not.toBe(body1.top_up.id)
    expect(body2.payment.redirect_url).toBeTruthy()

    await fetch(`${app.baseUrl}/payment/wallet/sep/fixture/${body2.payment.trx}`, {
      method: "POST",
      redirect: "manual",
    })
    await fetch(`${app.baseUrl}/payment/wallet/sep/callback?trx=${body2.payment.trx}`, {
      redirect: "manual",
    })
    await reconcileFixtureWalletSep(app.container, body2.top_up.id, new Date())

    const settled2 = await topUps.retrieveWalletTopUp(body2.top_up.id)
    expect(settled2.status).toBe("succeeded")
    expect(settled2.store_credit_transaction_id).toMatch(/^sc_trx_/)
    expect(settled2.store_credit_transaction_id).not.toBe(tx1)

    // Exactly 1 ledger credit per attempt, correct total balance, and replay of attempt 1 still has no redirect.
    const [seqAccount] = await storeCredit.listStoreCreditAccounts({
      customer_id: seqCustomer.id,
      currency_code: "irr",
    })
    const seqTxs = await storeCredit.listAccountTransactions({ account_id: seqAccount.id })
    expect(seqTxs.filter((tx) => tx.reference === "wallet_top_up")).toHaveLength(2)
    expect(Number((await storeCredit.retrieveAccountStats({ account_id: seqAccount.id })).balance)).toBe(
      amount1 + amount2,
    )

    const replay1AfterSecond = await storeFetch("/store/wallet/top-up/initiate", seqCustomer.token, {
      method: "POST",
      body: JSON.stringify({ amount: amount1, method: "sep", idempotency_key: seqKey1 }),
    })
    expect(replay1AfterSecond.status).toBe(200)
    const replay1AfterBody = await replay1AfterSecond.json()
    expect(replay1AfterBody.top_up.id).toBe(body1.top_up.id)
    expect(replay1AfterBody.payment.redirect_url).toBeNull()
    expect(replay1AfterBody.top_up.store_credit_transaction_id).toBe(tx1)
  })

  it("supports DB-filtered admin lookup older than 100 attempts, deterministic bounded pagination, and operator authorization", async () => {
    const topUps = topUpService()
    const shipmentOperator = await createAdminUser()
    const walletOperator = await createAdminUser()

    const oldSepOps = process.env.SEP_EVIDENCE_OPERATOR_IDS
    const oldWalletOps = process.env.WALLET_ADJUSTMENT_OPERATOR_IDS
    process.env.SEP_EVIDENCE_OPERATOR_IDS = shipmentOperator.id
    process.env.WALLET_ADJUSTMENT_OPERATOR_IDS = walletOperator.id

    try {
      const targetCustomerId = `cus_old_${randomUUID().slice(0, 8)}`
      const targetRef = `wtu_old_ref_${randomUUID()}`
      const targetTrx = `old_trx_${randomUUID().replace(/-/g, "").slice(0, 12)}`
      const targetBankCode = `00099${randomUUID().replace(/-/g, "").slice(0, 6)}`
      const targetLedgerTx = `sc_trx_old_${randomUUID().slice(0, 8)}`

      const oldest = await topUps.createWalletTopUps({
        customer_id: targetCustomerId,
        amount: 120_000,
        currency_code: "irr",
        gateway: "sep",
        status: "failed",
        issuance_state: "terminal_unpaid",
        payment_reference: targetRef,
        gateway_transaction_id: targetTrx,
        bank_tracking_code: targetBankCode,
        store_credit_transaction_id: targetLedgerTx,
      })

      // Ensure subsequent rows have strictly newer timestamps than `oldest`.
      await wait(10)

      const fillerRows = Array.from({ length: 104 }, (_, idx) => ({
        customer_id: targetCustomerId,
        amount: 100_000 + idx * 1_000,
        currency_code: "irr",
        gateway: "sep",
        status: idx % 2 === 0 ? "succeeded" : "pending",
        issuance_state: idx % 2 === 0 ? "credited" : "issued",
        payment_reference: `wtu_hist_${idx}_${randomUUID()}`,
      }))
      await topUps.createWalletTopUps(fillerRows)

      // Exact lookup finds the attempt older than the latest 100 across every unique identifier.
      for (const identifier of [
        oldest.id,
        targetRef,
        targetTrx,
        targetBankCode,
        targetLedgerTx,
      ]) {
        const res = await adminFetch(
          `/admin/wallet-top-ups?q=${encodeURIComponent(identifier)}`,
          walletOperator.token,
        )
        expect(res.status).toBe(200)
        const body = await res.json()
        expect(body.count).toBe(1)
        expect(body.top_ups).toHaveLength(1)
        expect(body.top_ups[0].id).toBe(oldest.id)
        expect(body.can_adjust).toBe(true)
      }

      // Exact customer_id lookup returns all 105 rows across bounded 25-item pages without duplicates.
      const seenCustomerIds: string[] = []
      for (let page = 0; page < 5; page++) {
        const offset = page * 25
        const pageRes = await adminFetch(
          `/admin/wallet-top-ups?q=${encodeURIComponent(targetCustomerId)}&limit=25&offset=${offset}`,
          walletOperator.token,
        )
        expect(pageRes.status).toBe(200)
        const pageBody = await pageRes.json()
        expect(pageBody.count).toBe(105)
        expect(pageBody.limit).toBe(25)
        expect(pageBody.offset).toBe(offset)
        expect(pageBody.top_ups).toHaveLength(page < 4 ? 25 : 5)
        seenCustomerIds.push(...pageBody.top_ups.map((item: { id: string }) => item.id))
      }
      expect(seenCustomerIds).toHaveLength(105)
      expect(new Set(seenCustomerIds).size).toBe(105)
      expect(seenCustomerIds[104]).toBe(oldest.id)

      // Combined DB status + exact identifier filter.
      const statusMatch = await adminFetch(
        `/admin/wallet-top-ups?q=${encodeURIComponent(oldest.id)}&status=failed`,
        walletOperator.token,
      )
      expect(statusMatch.status).toBe(200)
      expect((await statusMatch.json()).top_ups).toHaveLength(1)

      const statusMismatch = await adminFetch(
        `/admin/wallet-top-ups?q=${encodeURIComponent(oldest.id)}&status=succeeded`,
        walletOperator.token,
      )
      expect(statusMismatch.status).toBe(200)
      const mismatchBody = await statusMismatch.json()
      expect(mismatchBody.count).toBe(0)
      expect(mismatchBody.top_ups).toHaveLength(0)

      // Unfiltered bounded pages stay deterministic and non-overlapping across repeats.
      const page1A = await (await adminFetch("/admin/wallet-top-ups?limit=25&offset=0", walletOperator.token)).json()
      const page1B = await (await adminFetch("/admin/wallet-top-ups?limit=25&offset=0", walletOperator.token)).json()
      const page2 = await (await adminFetch("/admin/wallet-top-ups?limit=25&offset=25", walletOperator.token)).json()
      const page1Ids = page1A.top_ups.map((item: { id: string }) => item.id)
      const page2Ids = page2.top_ups.map((item: { id: string }) => item.id)
      expect(page1Ids).toEqual(page1B.top_ups.map((item: { id: string }) => item.id))
      expect(page1A.count).toBeGreaterThanOrEqual(105)
      expect(page2.count).toBe(page1A.count)
      expect(page1Ids).toHaveLength(25)
      expect(page2Ids).toHaveLength(25)
      expect(new Set([...page1Ids, ...page2Ids]).size).toBe(50)

      // Runtime validation rejects invalid limits, offsets, statuses, and unknown params with 400.
      for (const badQuery of [
        "limit=0",
        "limit=51",
        "offset=-1",
        "status=bogus",
        "unknown=1",
      ]) {
        const badRes = await adminFetch(`/admin/wallet-top-ups?${badQuery}`, walletOperator.token)
        expect(badRes.status).toBe(400)
      }

      // Authorization unchanged: unauthenticated -> 401; shipment operator -> can_adjust=false & 403 on write.
      const unauth = await fetch(`${app.baseUrl}/admin/wallet-top-ups`)
      expect(unauth.status).toBe(401)

      const shipRead = await adminFetch(
        `/admin/wallet-top-ups?q=${encodeURIComponent(oldest.id)}`,
        shipmentOperator.token,
      )
      expect(shipRead.status).toBe(200)
      expect((await shipRead.json()).can_adjust).toBe(false)

      const shipWrite = await adminFetch(
        `/admin/wallet-top-ups/${oldest.id}/discrepancy-reviews`,
        shipmentOperator.token,
        {
          method: "POST",
          body: JSON.stringify({ discrepancy_key: "unauth_check", source: "bank_statement" }),
        },
      )
      expect(shipWrite.status).toBe(403)
    } finally {
      if (oldSepOps === undefined) delete process.env.SEP_EVIDENCE_OPERATOR_IDS
      else process.env.SEP_EVIDENCE_OPERATOR_IDS = oldSepOps
      if (oldWalletOps === undefined) delete process.env.WALLET_ADJUSTMENT_OPERATOR_IDS
      else process.env.WALLET_ADJUSTMENT_OPERATOR_IDS = oldWalletOps
    }
  })

  const storefrontBrowser = process.env.SEP_STOREFRONT_PLAYWRIGHT_MODULE
  const browserTest = storefrontBrowser ? it : it.skip
  browserTest("completes authenticated wallet SEP top-up through the real Storefront and refreshes balance/history", async () => {
    const customer = await createCustomer()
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
    const storefront = spawn(
      "pnpm",
      ["--dir", "../storefront", "exec", "next", "dev", "-p", String(address.port), "-H", "127.0.0.1"],
      {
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
      },
    )

    try {
      for (let attempt = 0; ; attempt++) {
        if (storefront.exitCode !== null || attempt > 50) throw new Error("Fixture Storefront did not start")
        try {
          await fetch(`${origin}/account/wallet`, { signal: AbortSignal.timeout(1500) })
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
        const events: string[] = []
        page.on("pageerror", (err: Error) => events.push(`pageerror:${err.message}`))
        page.on("response", (res: { status(): number; url(): string; request(): { method(): string } }) => {
          events.push(`${res.request().method()}:${res.status()}:${new URL(res.url()).pathname}`)
        })
        await context.addCookies([{ name: "_medusa_jwt", value: customer.token, url: origin }])
        await page.goto(`${origin}/account/wallet`, { waitUntil: "domcontentloaded" })

        const amountInput = page.getByLabel("مبلغ شارژ (تومان)")
        const submitButton = page.locator('form button[type="submit"]')
        await amountInput.waitFor({ timeout: 20_000 })
        await page.getByText(/محدوده مجاز شارژ با درگاه سپ:/).waitFor({ timeout: 20_000 })
        // Enter 15,000 Toman -> sends 150,000 Rial. Wait for controlled comma formatting if Next hydration finishes mid-fill.
        await page.waitForFunction(
          () => Boolean((document.querySelector('form button[type="submit"]') as HTMLButtonElement | null)),
          undefined,
          { timeout: 20_000 },
        )
        for (let attempt = 0; attempt < 10; attempt++) {
          await amountInput.fill("15000")
          if ((await amountInput.inputValue()) === "15,000") break
          await wait(250)
        }
        expect(await amountInput.inputValue()).toMatch(/15/)
        await page.waitForFunction(
          () => {
            const btn = document.querySelector('form button[type="submit"]') as HTMLButtonElement | null
            return Boolean(btn && !btn.disabled)
          },
          undefined,
          { timeout: 20_000 },
        )
        await submitButton.click()
        try {
          await page.waitForURL(/\/payment\/wallet\/sep\/fixture\/sepfx_/, { timeout: 20_000 })
        } catch (err) {
          const bodyText = await page.locator("body").innerText().catch(() => "")
          throw new Error(`Did not redirect from ${page.url()} events=${JSON.stringify(events.slice(-15))}: ${bodyText.slice(-800)} (${String(err)})`)
        }
        await page.getByRole("button", { name: /Pay wallet top-up/i }).click()
        await page.waitForURL(/\/payment-result\?type=wallet_top_up&top_up_id=wtu_/)

        const resultUrl = new URL(page.url())
        expect(resultUrl.origin).toBe(origin)
        expect(resultUrl.pathname).toBe("/payment-result")
        const topUpId = resultUrl.searchParams.get("top_up_id")!
        await reconcileFixtureWalletSep(app.container, topUpId, new Date())
        await page.reload({ waitUntil: "domcontentloaded" })
        await page.getByText("شارژ کیف پول موفق بود").waitFor()
        await page.getByRole("link", { name: "مشاهده کیف پول" }).click()
        await page.waitForURL(/\/account\/wallet/)
        await page.getByText("15,000 تومان").or(page.getByText("۱۵٬۰۰۰ تومان")).first().waitFor()
      } finally {
        await browser.close()
      }
    } finally {
      if (oldStorefrontOrigin === undefined) delete process.env.STOREFRONT_PUBLIC_ORIGIN
      else process.env.STOREFRONT_PUBLIC_ORIGIN = oldStorefrontOrigin
      if (storefront.pid) {
        try {
          process.kill(-storefront.pid, "SIGTERM")
        } catch {
          // Process already exited.
        }
        await execFileAsync("pkill", ["-P", String(storefront.pid)]).catch(() => undefined)
      }
    }
  })
})
