import { execFile, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { createServer } from "node:net"
import { setTimeout as wait } from "node:timers/promises"
import { promisify } from "node:util"
import { ContainerRegistrationKeys, generateJwtToken, MathBN, Modules } from "@medusajs/framework/utils"
import {
  assignUserRolesWorkflow,
  createApiKeysWorkflow,
  createRbacRolesWorkflow,
  createRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"

import { WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY } from "../../src/policies/wallet-top-up-adjustment"
import { WALLET_ADJUSTMENT_PERMISSION_MESSAGE } from "../../src/modules/wallet-top-up/adjustment-permissions"
import { WALLET_TOP_UP_RESOLUTION_POLICY_KEY } from "../../src/policies/wallet-top-up-resolution"
import {
  WALLET_APPROVE_PERMISSION_MESSAGE,
  WALLET_RESOLUTION_PERMISSION_MESSAGE,
} from "../../src/modules/wallet-top-up/resolution-permissions"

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
import { sepIssuanceTiming } from "../../src/modules/payment-sep/reconciliation-timing"
import { resolveOriginalWalletSep } from "../../src/workflows/wallet/resolve-original-sep"
import {
  createLiveWalletSepAdapter,
  reconcileFixtureWalletSep,
  reconcileWalletSepTopUp,
  signalWalletSepTopUp,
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
    return { id: user.id, email: user.email, token }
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

  async function grantUserRoles(userId: string, roleIds: string[]) {
    await assignUserRolesWorkflow(app.container).run({
      input: { user_id: userId, role_ids: roleIds },
    })
  }

  async function createEmailPassAdminSession(roleIds: string[], label: string) {
    const suffix = randomUUID()
    const email = `wtu-${label}-${suffix}@example.test`
    const password = `TestPass!${suffix}`
    const user = await app.container.resolve(Modules.USER).createUsers({ email })
    if (roleIds.length) {
      await grantUserRoles(user.id, roleIds)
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
    const { token } = (await loginRes.json()) as { token: string }

    const sessionRes = await fetch(`${app.baseUrl}/auth/session`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(sessionRes.status).toBe(200)
    const rawCookie = sessionRes.headers.get("set-cookie")
    if (!rawCookie) throw new Error("Expected session cookie from POST /auth/session")
    const cookie = rawCookie.split(";")[0]
    return { id: user.id, email, token, cookie }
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

  async function awaitCredit(id: string) {
    for (let poll = 0; poll < 80; poll++) {
      const current = await topUpService().retrieveWalletTopUp(id)
      if (current.status === "succeeded") return current
      await wait(25)
    }
    throw new Error(`The wallet callback did not settle ${id}`)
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

  it("rejects concurrent ownership claims for the same payable link across payment purposes", async () => {
    const admissions = admissionService()
    const link = `https://api.jibimo.com/v2/ipg/redirect/${randomUUID()}`
    const checkout = {
      namespace: "live" as const, purpose: "checkout" as const, attempt_id: randomUUID(),
      gateway_transaction_id: randomUUID(), payable_link: link,
    }
    const wallet = {
      ...checkout, purpose: "wallet_top_up" as const, attempt_id: randomUUID(), gateway_transaction_id: randomUUID(),
    }
    const results = await Promise.allSettled([admissions.claimSepTransaction(checkout), admissions.claimSepTransaction(wallet)])
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    const winner = results[0].status === "fulfilled" ? checkout : wallet
    const saved = await admissions.claimSepTransaction(winner)
    expect(saved).toMatchObject({ attempt_id: winner.attempt_id, payable_link_key: expect.stringMatching(/^[a-f0-9]{64}$/) })
    await expect(admissions.claimSepTransaction({ ...winner, payable_link: link + "Other" })).rejects.toThrow()
    await expect(admissions.claimSepTransaction({ ...winner, attempt_id: randomUUID() })).rejects.toThrow()
    await expect(admissions.claimSepTransaction({
      ...winner, attempt_id: randomUUID(), gateway_transaction_id: randomUUID(),
      payable_link: link.replace("api.jibimo.com", "API.JIBIMO.COM:443"),
    })).rejects.toThrow()
  })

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
    const responses = [r1, r2, r3]
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409, 409])
    const b1 = await responses.find((response) => response.status === 200)!.json()
    const attemptId = b1.top_up.id
    expect(b1.payment.redirect_url).toBeTruthy()
    expect(await admissionService().findSepTransactionClaim("fixture", b1.payment.trx)).toMatchObject({
      attempt_id: attemptId, purpose: "wallet_top_up", payable_link_key: expect.stringMatching(/^[a-f0-9]{64}$/),
    })
    for (const blocked of responses.filter((response) => response.status === 409)) {
      expect(await blocked.json()).toMatchObject({ attempt_id: attemptId, code: "SEP_PAYMENT_ATTEMPT_BLOCKED" })
    }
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

    // A replay of the original key resolves to the same hold.
    const replay = await storeFetch("/store/wallet/top-up/initiate", owner.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: key1 }),
    })
    expect(replay.status).toBe(409)
    expect(await replay.json()).toMatchObject({
      attempt_id: attemptId, code: "SEP_PAYMENT_ATTEMPT_BLOCKED", retry_wait_seconds: expect.any(Number),
    })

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
      expect(failBody.code).toBe("SEP_PAYMENT_ISSUANCE_FAILED")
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
    expect(heldFresh.status).toBe(409)
    expect(await heldFresh.json()).toMatchObject({ attempt_id: expiredAttempt.id, retry_wait_seconds: null })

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
      expect(staleRes.status).toBe(409)
      const staleBody = await staleRes.json()
      const stored = await topUps.retrieveWalletTopUp(staleBody.attempt_id)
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
    const failBeforeCredit = jest
      .spyOn(storeCredit, "creditAccounts")
      .mockRejectedValueOnce(new Error("crash before wallet credit"))
    const eventBus = app.container.resolve(Modules.EVENT_BUS)
    const emit = eventBus.emit.bind(eventBus)
    // Keep callback scheduling real while the test drives the fault-injected worker.
    const dispatch = jest.spyOn(eventBus, "emit").mockImplementation(async (event, options) => {
      if (!Array.isArray(event) && event.name === "sep.wallet-top-up.callback-received") return
      return emit(event, options)
    })

    try {
      const cb1 = await fetch(`${app.baseUrl}${cbLocation}`, { redirect: "manual" })
      expect(cb1.status).toBe(302)
      const redirectUrl = new URL(cb1.headers.get("location")!)
      expect(redirectUrl.searchParams.get("type")).toBe("wallet_top_up")
      expect(redirectUrl.searchParams.get("top_up_id")).toBe(created.id)
      expect(dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ name: "sep.wallet-top-up.callback-received", data: { id: created.id, fixture: true } }),
      )

      await expect(reconcileFixtureWalletSep(app.container, created.id, new Date())).rejects.toThrow(
        "وضعیت واریز به کیف پول نیازمند بررسی است.",
      )
    } finally {
      dispatch.mockRestore()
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
      expect(res.status).toBe(409)
      expect(await res.json()).toMatchObject({ attempt_id: created.id, retry_wait_seconds: null })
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

    // Replaying key1 after matched 100 settlement/closure returns original success without redirect.
    expect(settled.link_closed_at).not.toBeNull()
    expect(settled.active_unresolved).toBe(false)
    const replayCredited = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: key1 }),
    })
    expect(replayCredited.status).toBe(200)
    expect(await replayCredited.json()).toMatchObject({
      top_up: { id: created.id, status: "succeeded", store_credit_transaction_id: committedTxId },
      payment: { redirect_url: null, trx },
    })

    // Step 3: After matched 100/101 closed the link, fresh key creates an independent attempt.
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
      expect(pausedReplay.status).toBe(409)
      expect(await pausedReplay.json()).toMatchObject({ attempt_id: secondTopUp.id, code: "SEP_PAYMENT_ATTEMPT_BLOCKED" })

      const pay = await fetch(`${app.baseUrl}/payment/wallet/sep/fixture/${secondPayment.trx}`, {
        method: "POST",
        redirect: "manual",
      })
      expect(pay.status).toBe(303)
      const callback = await fetch(`${app.baseUrl}${pay.headers.get("location")}`, { redirect: "manual" })
      expect(callback.status).toBe(302)
      expect(new URL(callback.headers.get("location")!).searchParams.get("top_up_id")).toBe(secondTopUp.id)
      await awaitCredit(secondTopUp.id)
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

  it("retains the wallet hold after three inconclusive slots and a late callback", async () => {
    const customer = await createCustomer()
    const topUps = topUpService()
    const init = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `unpaid_${randomUUID()}` }),
    })
    expect(init.status).toBe(200)
    const { top_up: topUp, payment } = await init.json()
    const issued = await topUps.retrieveWalletTopUp(topUp.id)
    let clock = issued.next_check_at!
    expect(issued.link_expires_at!.getTime() - issued.link_issued_at!.getTime()).toBe(600_000)
    expect(clock.getTime() - issued.link_issued_at!.getTime()).toBe(660_000)
    await reconcileFixtureWalletSep(app.container, topUp.id, new Date(clock.getTime() - 1))
    expect(await topUps.listWalletTopUpGatewayCalls({ top_up_id: topUp.id })).toHaveLength(0)
    for (let i = 0; i < WALLET_SEP_RETRY_LIMIT; i++) {
      const adapter = { inquire: async () => null, verify: async () => null }
      await Promise.all([
        reconcileWalletSepTopUp(app.container, topUp.id, clock, adapter),
        reconcileWalletSepTopUp(app.container, topUp.id, clock, adapter),
      ])
      const attempt = await topUps.retrieveWalletTopUp(topUp.id)
      expect(attempt.inquiry_slots_completed).toBe(i + 1)
      if (attempt.next_check_at) {
        const [last] = await topUps.listWalletTopUpGatewayCalls({ top_up_id: topUp.id }, {
          order: { completed_at: "DESC" }, take: 1,
        })
        expect(attempt.next_check_at.getTime() - last.completed_at!.getTime()).toBe(15_000)
        clock = attempt.next_check_at
      }
    }
    const cb = await fetch(`${app.baseUrl}/payment/wallet/sep/callback?trx=${payment.trx}`, { redirect: "manual" })
    expect(cb.status).toBe(302)
    await reconcileFixtureWalletSep(app.container, topUp.id, clock)
    expect(await topUps.retrieveWalletTopUp(topUp.id)).toMatchObject({
      issuance_state: "review", active_unresolved: true, next_check_at: null,
      inquiry_slots_completed: WALLET_SEP_RETRY_LIMIT, callback_received_at: expect.any(Date),
    })
    expect(await topUps.listWalletTopUpGatewayCalls({ top_up_id: topUp.id })).toHaveLength(3)
  })

  it("allows a new same-amount key after expiry while replaying the old key without issuing a link", async () => {
    const customer = await createCustomer()
    const oldKey = `expiry_${randomUUID()}`
    const submit = (key: string) => storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: key }),
    })
    const { top_up: original, payment } = await (await submit(oldKey)).json()
    const topUps = topUpService()
    const row = await topUps.retrieveWalletTopUp(original.id)
    expect((await submit(`blocked_${randomUUID()}`)).status).toBe(409)
    const eventBus = app.container.resolve(Modules.EVENT_BUS)
    const emit = eventBus.emit.bind(eventBus)
    const dispatch = jest.spyOn(eventBus, "emit").mockImplementation(async (event, options) => {
      if (!Array.isArray(event) && event.name === "sep.wallet-top-up.callback-received") {
        throw new Error("Fixture event bus unavailable")
      }
      return emit(event, options)
    })
    try {
      const callback = await fetch(`${app.baseUrl}/payment/wallet/sep/callback?trx=${payment.trx}`, { redirect: "manual" })
      expect(callback.status).toBe(302)
      expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ name: "sep.wallet-top-up.callback-received" }))
      expect(await topUps.retrieveWalletTopUp(row.id)).toMatchObject({
        active_unresolved: true, callback_received_at: expect.any(Date), next_check_at: expect.any(Date),
      })
    } finally {
      dispatch.mockRestore()
    }
    await reconcileFixtureWalletSep(app.container, row.id, row.next_check_at!)
    const replay = await submit(oldKey)
    expect(replay.status).toBe(200)
    expect(await replay.json()).toMatchObject({
      top_up: { id: row.id, status: "failed", failure_reason: "payment_expired_unpaid", store_credit_transaction_id: null },
      payment: { redirect_url: null, trx: payment.trx },
    })
    const replacement = await submit(`replacement_${randomUUID()}`)
    expect(replacement.status).toBe(200)
    expect(await replacement.json()).toMatchObject({
      top_up: { id: expect.not.stringMatching(row.id), amount: AMOUNT },
      payment: { trx: expect.not.stringMatching(payment.trx), redirect_url: expect.any(String) },
    })
  })

  it("allows evidence-backed legacy cancellation only through the dedicated wallet grant", async () => {
    const customer = await createCustomer()
    const admin = await createAdminUser()
    const init = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `resolution_${randomUUID()}` }),
    })
    expect(init.status).toBe(200)
    const { top_up: attempt, payment } = await init.json()
    const topUps = topUpService()
    await topUps.updateWalletTopUps({ id: attempt.id, issuance_state: "review", next_check_at: null, link_issued_at: null, link_expires_at: null })
    await admissionService().updateSepGatewayFixtures({ id: payment.trx, closed_at: new Date() })
    const path = `/admin/wallet-top-ups/${attempt.id}/original-resolution`
    const action = (body: Record<string, unknown>) => adminFetch(path, admin.token, { method: "POST", body: JSON.stringify(body) })
    const oldLegacyList = process.env.SEP_WALLET_TOP_UP_RESOLUTION_OPERATOR_IDS
    try {
      process.env.SEP_WALLET_TOP_UP_RESOLUTION_OPERATOR_IDS = admin.id
      expect((await action({ action: "recheck" })).status).toBe(403)
      const resolutionRole = await createRoleWithPolicies(`wtu-res-${randomUUID()}`, [
        WALLET_TOP_UP_RESOLUTION_POLICY_KEY,
      ])
      await grantUserRoles(admin.id, [resolutionRole.id])
      const rejected = {
        action: "reject", decision_id: randomUUID(), evidence_call_id: "missing", reason: "Fixture closed unpaid",
      }
      expect((await action(rejected)).status).toBe(409)
      const recheck = await action({ action: "recheck" })
      expect(recheck.status).toBe(200)
      rejected.evidence_call_id = (await recheck.json()).evidence_call_id
      const decisions = await Promise.all([action(rejected), action(rejected)])
      expect(decisions.map((response) => response.status)).toEqual([204, 204])
      expect(await topUps.retrieveWalletTopUp(attempt.id)).toMatchObject({
        issuance_state: "terminal_unpaid", active_unresolved: false, store_credit_transaction_id: null,
        original_resolution: { actor_id: admin.id, ...rejected },
      })
      await topUps.updateWalletTopUpGatewayCalls({
        id: rejected.evidence_call_id, requested_at: new Date(Date.now() - 15_001),
      })
      await admissionService().updateSepGatewayFixtures({
        id: payment.trx, paid_at: new Date(), verified_at: new Date(),
      })
      expect((await action({ action: "recheck" })).status).toBe(200)
      expect(await topUps.retrieveWalletTopUp(attempt.id)).toMatchObject({
        issuance_state: "terminal_unpaid", active_unresolved: false, store_credit_transaction_id: null,
        failure_reason: "late_payment_requires_reconciliation",
        original_resolution: { actor_id: admin.id, ...rejected },
      })
    } finally {
      if (oldLegacyList === undefined) delete process.env.SEP_WALLET_TOP_UP_RESOLUTION_OPERATOR_IDS
      else process.env.SEP_WALLET_TOP_UP_RESOLUTION_OPERATOR_IDS = oldLegacyList
    }
  })

  it("re-inquires after a wallet Verify timeout and credits the original top-up once", async () => {
    const customer = await createCustomer()
    const init = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `timeout_${randomUUID()}` }),
    })
    expect(init.status).toBe(200)
    const { top_up: topUp, payment } = await init.json()
    const topUps = topUpService()
    const original = await topUps.retrieveWalletTopUp(topUp.id)
    const now = original.next_check_at!
    await topUps.updateWalletTopUps({ id: topUp.id, callback_received_at: new Date(now.getTime() - 1) })
    const evidence = { trx: payment.trx, amount: AMOUNT, terminal: null }
    const inquire = jest.fn()
      .mockResolvedValueOnce({ ...evidence, status: 0, state: 99 })
      .mockResolvedValue({ ...evidence, status: 1, state: 101, original_request_closed: true })
    const verify = jest.fn().mockRejectedValue(new SepGatewayError("unknown", undefined, "timeout"))
    await reconcileWalletSepTopUp(app.container, topUp.id, now, { inquire, verify })
    const pending = await topUps.retrieveWalletTopUp(topUp.id)
    expect(pending.inquiry_slots_completed).toBe(1)
    await Promise.all([
      reconcileWalletSepTopUp(app.container, topUp.id, pending.next_check_at!, { inquire, verify }),
      reconcileWalletSepTopUp(app.container, topUp.id, pending.next_check_at!, { inquire, verify }),
    ])
    expect(inquire).toHaveBeenCalledTimes(2)
    expect(inquire.mock.calls[1][0].gateway_transaction_id).toBe(evidence.trx)
    expect(verify).toHaveBeenCalledTimes(1)
    expect(await topUps.retrieveWalletTopUp(topUp.id)).toMatchObject({
      issuance_state: "credited", active_unresolved: false, inquiry_slots_completed: 2,
      store_credit_transaction_id: expect.any(String),
    })
  })

  it("enforces wallet-specific manual discrepancy authorization, idempotent credit/debit/no-adjustment, insufficient balance, and crash recovery", async () => {
    const customer = await createCustomer()
    const shipmentOperator = await createAdminUser()
    const walletOperator = await createAdminUser()
    const adjustmentRole = await createRoleWithPolicies(`WalletAdjOps-${randomUUID()}`, [
      WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY,
    ])
    const unprivilegedRole = await createRoleWithPolicies(`ShipmentOps-${randomUUID()}`, [
      "order:read",
    ])
    await grantUserRoles(shipmentOperator.id, [unprivilegedRole.id])
    await grantUserRoles(walletOperator.id, [adjustmentRole.id])
    const topUps = topUpService()
    const storeCredit = storeCreditService()

    const oldSepOps = process.env.SEP_EVIDENCE_OPERATOR_IDS
    process.env.SEP_EVIDENCE_OPERATOR_IDS = shipmentOperator.id

    try {
      // Seed a succeeded SEP top-up with 100,000 IRR credit.
      const init = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
        method: "POST",
        body: JSON.stringify({ amount: 100_000, method: "sep", idempotency_key: `adj_${randomUUID()}` }),
      })
      const { top_up: topUp, payment } = await init.json()
      await fetch(`${app.baseUrl}/payment/wallet/sep/fixture/${payment.trx}`, { method: "POST", redirect: "manual" })
      await signalWalletSepTopUp(app.container, payment.trx, true, new Date())
      await reconcileFixtureWalletSep(app.container, topUp.id, (await topUps.retrieveWalletTopUp(topUp.id)).next_check_at!)

      const settled = await topUps.retrieveWalletTopUp(topUp.id)
      const originalCreditId = settled.store_credit_transaction_id!
      expect(settled.status).toBe("succeeded")

      // Unauthorized operator (even with SEP_EVIDENCE_OPERATOR_IDS) gets 403 and can_adjust=false.
      const listUnauth = await adminFetch(`/admin/wallet-top-ups?q=${topUp.id}`, shipmentOperator.token)
      expect(listUnauth.status).toBe(200)
      expect(await listUnauth.json()).toMatchObject({
        can_adjust: false,
        adjustment_access_message: WALLET_ADJUSTMENT_PERMISSION_MESSAGE,
      })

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

      const debitPayload = {
        decision_type: "debit",
        amount: 150_000,
        reason: "Reverse excess credit",
        evidence_reference: "BANK-REV-150",
      }
      const debitTooHigh = await adminFetch(
        `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review2.id}/resolve`,
        walletOperator.token,
        {
          method: "POST",
          body: JSON.stringify(debitPayload),
        },
      )
      expect(debitTooHigh.status).toBe(409)
      expect(Number((await storeCredit.retrieveAccountStats({ account_id: settled.store_credit_account_id! })).balance)).toBe(
        100_000,
      )
      const insufficientRev = await topUps.retrieveWalletTopUpDiscrepancyReview(review2.id)
      expect(insufficientRev.status).toBe("insufficient_balance")
      expect(insufficientRev.decision_type).toBe("debit")
      expect(MathBN.convert(insufficientRev.approved_amount ?? 0).toNumber()).toBe(150_000)
      expect(insufficientRev.decision_id).toMatch(/^wtuadj_/)
      expect(insufficientRev.operator_id).toBe(walletOperator.id)
      expect(insufficientRev.store_credit_transaction_id).toBeNull()
      expect(insufficientRev.resolved_at).toBeNull()
      const insufficientTxs = await storeCredit.listAccountTransactions({
        account_id: settled.store_credit_account_id!,
      })
      expect(insufficientTxs).toHaveLength(1)
      expect(insufficientTxs.filter((tx) => tx.reference === WALLET_TOP_UP_ADJUSTMENT_REFERENCE)).toHaveLength(0)
      expect((await topUps.retrieveWalletTopUp(topUp.id)).store_credit_transaction_id).toBe(originalCreditId)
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
            body: JSON.stringify(debitPayload),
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
            body: JSON.stringify(debitPayload),
          },
        ),
        adminFetch(
          `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review2.id}/resolve`,
          walletOperator.token,
          {
            method: "POST",
            body: JSON.stringify(debitPayload),
          },
        ),
      ])
      expect(recoveredRes.status).toBe(200)
      expect(replayRes.status).toBe(200)
      const recoveredBody = await recoveredRes.json()
      const replayBody = await replayRes.json()
      expect([recoveredBody.replayed, replayBody.replayed].sort()).toEqual([false, true])

      const resolvedRev = await topUps.retrieveWalletTopUpDiscrepancyReview(review2.id)
      expect(resolvedRev.status).toBe("resolved_adjusted")
      expect(resolvedRev.decision_id).toBe(preservedDecisionId)
      expect(resolvedRev.store_credit_transaction_id).toMatch(/^sc_trx_/)
      for (const body of [recoveredBody, replayBody]) {
        expect(body.review).toMatchObject({
          id: review2.id,
          status: "resolved_adjusted",
          decision_type: "debit",
          decision_id: preservedDecisionId,
          store_credit_transaction_id: resolvedRev.store_credit_transaction_id,
          operator_id: walletOperator.id,
        })
        expect(MathBN.convert(body.review.approved_amount).toNumber()).toBe(150_000)
      }

      // Sequential exact replay returns replayed=true with identical decision and debit ledger entry IDs.
      const debitReplayRes = await adminFetch(
        `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review2.id}/resolve`,
        walletOperator.token,
        {
          method: "POST",
          body: JSON.stringify(debitPayload),
        },
      )
      expect(debitReplayRes.status).toBe(200)
      const debitReplayBody = await debitReplayRes.json()
      expect(debitReplayBody.replayed).toBe(true)
      expect(debitReplayBody.review.id).toBe(review2.id)
      expect(debitReplayBody.review.decision_id).toBe(preservedDecisionId)
      expect(debitReplayBody.review.store_credit_transaction_id).toBe(resolvedRev.store_credit_transaction_id)
      expect(debitReplayBody.review.operator_id).toBe(walletOperator.id)

      expect(Number((await storeCredit.retrieveAccountStats({ account_id: settled.store_credit_account_id! })).balance)).toBe(0)
      const postDebitTxs = await storeCredit.listAccountTransactions({
        account_id: settled.store_credit_account_id!,
      })
      const debitAdjustmentTxs = postDebitTxs.filter(
        (tx) => tx.reference === WALLET_TOP_UP_ADJUSTMENT_REFERENCE && tx.reference_id === preservedDecisionId,
      )
      expect(debitAdjustmentTxs).toHaveLength(1)
      expect(debitAdjustmentTxs[0].id).toBe(resolvedRev.store_credit_transaction_id)
      expect(debitAdjustmentTxs[0].type).toBe("debit")
      expect(Number(debitAdjustmentTxs[0].amount)).toBe(150_000)

      // Open a third review for credit adjustment (+20,000 IRR).
      const open3 = await adminFetch(`/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews`, walletOperator.token, {
        method: "POST",
        body: JSON.stringify({ discrepancy_key: "undercredit_1", source: "bank_statement", summary: "Short credit" }),
      })
      const review3 = (await open3.json()).review
      const creditPayload = {
        decision_type: "credit",
        amount: 20_000,
        reason: "Credit missing difference",
        evidence_reference: "BANK-CR-20",
      }
      const creditRes = await adminFetch(
        `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review3.id}/resolve`,
        walletOperator.token,
        {
          method: "POST",
          body: JSON.stringify(creditPayload),
        },
      )
      expect(creditRes.status).toBe(200)
      const creditBody = await creditRes.json()
      expect(creditBody.replayed).toBe(false)
      expect(creditBody.review).toMatchObject({
        id: review3.id,
        status: "resolved_adjusted",
        decision_type: "credit",
        operator_id: walletOperator.id,
      })
      expect(MathBN.convert(creditBody.review.approved_amount).toNumber()).toBe(20_000)
      expect(creditBody.review.decision_id).toMatch(/^wtuadj_/)
      expect(creditBody.review.store_credit_transaction_id).toMatch(/^sc_trx_/)

      // Exact replay of the authenticated credit resolve request is idempotent and does not double-credit.
      const creditReplayRes = await adminFetch(
        `/admin/wallet-top-ups/${topUp.id}/discrepancy-reviews/${review3.id}/resolve`,
        walletOperator.token,
        {
          method: "POST",
          body: JSON.stringify(creditPayload),
        },
      )
      expect(creditReplayRes.status).toBe(200)
      const creditReplayBody = await creditReplayRes.json()
      expect(creditReplayBody.replayed).toBe(true)
      expect(creditReplayBody.review.id).toBe(creditBody.review.id)
      expect(creditReplayBody.review.decision_id).toBe(creditBody.review.decision_id)
      expect(creditReplayBody.review.store_credit_transaction_id).toBe(
        creditBody.review.store_credit_transaction_id,
      )
      expect(creditReplayBody.review.operator_id).toBe(walletOperator.id)

      // Original top-up credit is completely preserved and separate from adjustment entries.
      const finalTopUp = await topUps.retrieveWalletTopUp(topUp.id)
      expect(finalTopUp.store_credit_transaction_id).toBe(originalCreditId)
      expect(Number((await storeCredit.retrieveAccountStats({ account_id: settled.store_credit_account_id! })).balance)).toBe(
        20_000,
      )
      const txs = await storeCredit.listAccountTransactions({ account_id: settled.store_credit_account_id! })
      const adjustmentTxs = txs.filter((tx) => tx.reference === WALLET_TOP_UP_ADJUSTMENT_REFERENCE)
      expect(adjustmentTxs).toHaveLength(2)
      const creditAdjustmentTxs = adjustmentTxs.filter((tx) => tx.reference_id === creditBody.review.decision_id)
      expect(creditAdjustmentTxs).toHaveLength(1)
      expect(creditAdjustmentTxs[0].id).toBe(creditBody.review.store_credit_transaction_id)
      expect(creditAdjustmentTxs[0].type).toBe("credit")
      expect(Number(creditAdjustmentTxs[0].amount)).toBe(20_000)
    } finally {
      if (oldSepOps === undefined) delete process.env.SEP_EVIDENCE_OPERATOR_IDS
      else process.env.SEP_EVIDENCE_OPERATOR_IDS = oldSepOps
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
      link_issued_at: new Date(Date.now() - 660_000),
      link_expires_at: new Date(Date.now() - 60_000),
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
    // TOPUP-12: matched status=1/state_code=100 closes the owned link and releases hold after durable credit settlement.
    expect(creditedLive.link_closed_at).not.toBeNull()
    expect(creditedLive.active_unresolved).toBe(false)
    expect((await admissions.findSepTransactionClaim("live", liveTrx))?.attempt_id).toBe(liveAttempt.id)

    // Credited-but-held row without a claim keeps hold until correlated closure evidence arrives.
    const heldTrx = `held_${randomUUID().replace(/-/g, "").slice(0, 16)}`
    const heldAttempt = await topUps.createWalletTopUps({
      customer_id: customer.id,
      amount: AMOUNT,
      currency_code: "irr",
      gateway: "sep",
      status: "succeeded",
      payment_reference: `wtu_held_${randomUUID()}`,
      idempotency_key: `held_key_${randomUUID()}`,
      issuance_state: "credited",
      gateway_expected_terminal: "123456",
      gateway_transaction_id: heldTrx,
      gateway_link: `https://api.jibimo.com/v2/ipg/redirect/${heldTrx}`,
      store_credit_transaction_id: `sc_trx_held_${randomUUID()}`,
      next_check_at: new Date(t0.getTime() + 65_000),
      active_unresolved: true,
    })

    // Mismatched closure observations (wrong trx, wrong amount, wrong terminal) & missing/error keep held.
    const badObservations: Array<() => Promise<WalletSepObservation | null>> = [
      async () => ({ trx: "wrong_trx", amount: AMOUNT, status: 1, state: 101, terminal: "123456", original_request_closed: true }),
      async () => ({ trx: heldTrx, amount: AMOUNT + 10_000, status: 1, state: 101, terminal: "123456", original_request_closed: true }),
      async () => ({ trx: heldTrx, amount: AMOUNT, status: 1, state: 101, terminal: "999999", original_request_closed: true }),
      async () => null,
      async () => { throw new SepGatewayError("unknown", 503, "temporary_outage") },
    ]
    let clock = new Date(t0.getTime() + 65_000)
    for (const inquire of badObservations) {
      await reconcileWalletSepTopUp(app.container, heldAttempt.id, clock, {
        inquire,
        verify: async () => null,
      })
      const stillHeld = await topUps.retrieveWalletTopUp(heldAttempt.id)
      expect(stillHeld.link_closed_at).toBeNull()
      expect(stillHeld.active_unresolved).toBe(true)
      clock = new Date(clock.getTime() + 65_000)
    }

    // Correlated closure observation persists before releasing active_unresolved.
    await reconcileWalletSepTopUp(app.container, heldAttempt.id, clock, {
      inquire: async () => ({
        trx: heldTrx,
        amount: AMOUNT,
        status: 1,
        state: 101,
        terminal: "123456",
        original_request_closed: true,
      }),
      verify: async () => null,
    })
    const releasedLive = await topUps.retrieveWalletTopUp(heldAttempt.id)
    expect(releasedLive.link_closed_at).not.toBeNull()
    expect(releasedLive.active_unresolved).toBe(false)
    expect(releasedLive.next_check_at).toBeNull()

    const liveCalls = await topUps.listWalletTopUpGatewayCalls(
      { top_up_id: heldAttempt.id },
      { order: { requested_at: "ASC", id: "ASC" } },
    )
    expect(liveCalls.length).toBeGreaterThanOrEqual(6)
    const lastCall = liveCalls[liveCalls.length - 1]
    expect(lastCall.completed_at).not.toBeNull()
    expect(lastCall.observation).toMatchObject({
      operation: "inquire",
      trx: heldTrx,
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
    const settled1 = await awaitCredit(body1.top_up.id)
    expect(settled1.status).toBe("succeeded")
    expect(settled1.active_unresolved).toBe(false)
    expect(settled1.link_closed_at).not.toBeNull()
    const tx1 = settled1.store_credit_transaction_id!

    // Replay of first successful attempt returns no redirect.
    const replay1 = await storeFetch("/store/wallet/top-up/initiate", seqCustomer.token, {
      method: "POST",
      body: JSON.stringify({ amount: amount1, method: "sep", idempotency_key: seqKey1 }),
    })
    expect(replay1.status).toBe(200)
    expect(await replay1.json()).toMatchObject({
      top_up: { id: body1.top_up.id, status: "succeeded" },
      payment: { redirect_url: null, trx: body1.payment.trx },
    })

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
    const settled2 = await awaitCredit(body2.top_up.id)
    expect(settled2.status).toBe("succeeded")
    expect(settled2.store_credit_transaction_id).toMatch(/^sc_trx_/)
    expect(settled2.store_credit_transaction_id).not.toBe(tx1)

    // Exactly 1 ledger credit per attempt, correct total balance, and replay of attempt 1 still has no redirect.
    const [seqAccount] = await storeCredit.listStoreCreditAccounts({
      customer_id: seqCustomer.id,
      currency_code: "irr",
    })
    const seqTxs = await storeCredit.listAccountTransactions({ account_id: seqAccount.id })
    const originalCredits = seqTxs.filter((tx) => tx.reference === "wallet_top_up")
    expect(originalCredits).toHaveLength(2)
    expect(originalCredits).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "credit", reference_id: body1.top_up.id, id: tx1 }),
      expect.objectContaining({ type: "credit", reference_id: body2.top_up.id, id: settled2.store_credit_transaction_id }),
    ]))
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
    const adjustmentRole = await createRoleWithPolicies(`WalletAdjLookup-${randomUUID()}`, [
      WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY,
    ])
    const unprivilegedRole = await createRoleWithPolicies(`ShipmentLookup-${randomUUID()}`, [
      "order:read",
    ])
    await grantUserRoles(shipmentOperator.id, [unprivilegedRole.id])
    await grantUserRoles(walletOperator.id, [adjustmentRole.id])

    const oldSepOps = process.env.SEP_EVIDENCE_OPERATOR_IDS
    process.env.SEP_EVIDENCE_OPERATOR_IDS = shipmentOperator.id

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
    }
  })

  it("applies the bank-error retry policy and full 5-slot sequence with reserved +11 fallback for wallet top-up (TOPUP-9/10)", async () => {
    const topUps = topUpService()
    const storeCredit = storeCreditService()

    // 1. Two bodyless 424s close eligible attempt as unpaid with 0 ledger credits and release customer hold
    const c1 = await createCustomer()
    const init1 = await (await storeFetch("/store/wallet/top-up/initiate", c1.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `b424_${randomUUID()}` }),
    })).json()
    const w1 = await topUps.retrieveWalletTopUp(init1.top_up.id)
    const err424 = new SepGatewayError("unknown", 424, "temporary_outage")
    const inquire424 = jest.fn().mockRejectedValue(err424)
    const tEarly = new Date(w1.link_issued_at!.getTime() + 60_000)
    await topUps.updateWalletTopUps({ id: w1.id, next_check_at: tEarly })
    await reconcileWalletSepTopUp(app.container, w1.id, tEarly, { inquire: inquire424, verify: jest.fn() })
    const mid1 = await topUps.retrieveWalletTopUp(w1.id)
    expect(mid1).toMatchObject({ active_unresolved: true, inquiry_slots_completed: 1 })
    expect(mid1.next_check_at!.getTime()).toBeLessThan(w1.link_issued_at!.getTime() + 660_000)
    await reconcileWalletSepTopUp(app.container, w1.id, mid1.next_check_at!, { inquire: inquire424, verify: jest.fn() })
    expect(await topUps.retrieveWalletTopUp(w1.id)).toMatchObject({
      issuance_state: "terminal_unpaid",
      status: "failed",
      active_unresolved: false,
      store_credit_transaction_id: null,
      reconciliation_state: { bank_error_count: 2, terminal_outcome: "bank_error_unpaid" },
    })
    expect(await storeCredit.listStoreCreditAccounts({ customer_id: c1.id, currency_code: "irr" })).toHaveLength(0)

    // 2. Full 5-slot sequence: 3 ordinary (3rd = -4 with 25s backoff) -> 1 bank_error_retry (< +11, 0/0) -> 1 reserved_fallback (>= +11, 0/0)
    const c2 = await createCustomer()
    const init2 = await (await storeFetch("/store/wallet/top-up/initiate", c2.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `seq5_${randomUUID()}` }),
    })).json()
    const w2 = await topUps.retrieveWalletTopUp(init2.top_up.id)
    const trx2 = w2.gateway_transaction_id!
    const issued2 = w2.link_issued_at!
    await topUps.updateWalletTopUps({ id: w2.id, next_check_at: new Date(issued2.getTime() + 60_000) })

    const adapter2 = {
      inquire: jest.fn()
        .mockRejectedValueOnce(new SepGatewayError("unknown", undefined, "timeout"))
        .mockRejectedValueOnce(new SepGatewayError("unknown", 503, "temporary_outage"))
        .mockRejectedValueOnce(new SepGatewayError("unknown", 424, "temporary_outage", false, undefined, 25_000))
        .mockResolvedValueOnce({ trx: trx2, amount: AMOUNT, terminal: null, status: 0, state: 0 })
        .mockResolvedValueOnce({ trx: trx2, amount: AMOUNT, terminal: null, status: 0, state: 0 }),
      verify: jest.fn(),
    }

    let current = await topUps.retrieveWalletTopUp(w2.id)
    await reconcileWalletSepTopUp(app.container, w2.id, current.next_check_at!, adapter2)
    const t2 = new Date(issued2.getTime() + 120_000)
    await topUps.updateWalletTopUps({ id: w2.id, next_check_at: t2 })
    await reconcileWalletSepTopUp(app.container, w2.id, t2, adapter2)
    const t3 = new Date(issued2.getTime() + 180_000)
    await topUps.updateWalletTopUps({ id: w2.id, next_check_at: t3 })
    await reconcileWalletSepTopUp(app.container, w2.id, t3, adapter2)
    current = await topUps.retrieveWalletTopUp(w2.id)
    expect(current.inquiry_slots_completed).toBe(3)
    expect(current.next_check_at!.getTime()).toBeLessThan(issued2.getTime() + 660_000)
    expect(current.reconciliation_state).toMatchObject({
      bank_error_count: 1,
      pending_slot: { slot_id: "bank_error_retry:1", kind: "bank_error_retry" },
    })

    // Callback during bank_error_retry backoff cannot promote or reset deadline
    await fetch(`${app.baseUrl}/payment/wallet/sep/callback?trx=${trx2}`, { redirect: "manual" })
    expect((await topUps.retrieveWalletTopUp(w2.id)).next_check_at!.getTime()).toBe(current.next_check_at!.getTime())

    await reconcileWalletSepTopUp(app.container, w2.id, current.next_check_at!, adapter2)
    current = await topUps.retrieveWalletTopUp(w2.id)
    expect(current).toMatchObject({
      active_unresolved: true,
      inquiry_slots_completed: 3,
      unpaid_poll_observed: true,
      reconciliation_state: {
        bank_error_retry_finalized: true,
        reserved_fallback_slot_id: "reserved_fallback:1",
        pending_slot: { slot_id: "reserved_fallback:1", kind: "reserved_fallback" },
      },
    })
    expect(current.next_check_at!.getTime()).toBe(issued2.getTime() + 660_000)

    await reconcileWalletSepTopUp(app.container, w2.id, current.next_check_at!, adapter2)
    const closed2 = await topUps.retrieveWalletTopUp(w2.id)
    expect(closed2).toMatchObject({
      issuance_state: "terminal_unpaid",
      status: "failed",
      active_unresolved: false,
      next_check_at: null,
      reconciliation_state: { reserved_fallback_finalized: true, terminal_outcome: "expired_unpaid" },
    })
    expect((closed2.reconciliation_state as { slots: unknown[] }).slots).toHaveLength(5)
    expect(adapter2.inquire).toHaveBeenCalledTimes(5)

    // 3. Conflicting 424 and existing financial credit preserve hold in review
    const c3 = await createCustomer()
    const init3 = await (await storeFetch("/store/wallet/top-up/initiate", c3.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `conf424_${randomUUID()}` }),
    })).json()
    const w3 = await topUps.retrieveWalletTopUp(init3.top_up.id)
    await reconcileWalletSepTopUp(app.container, w3.id, w3.next_check_at!, {
      inquire: jest.fn().mockRejectedValue(
        new SepGatewayError("unknown", 424, "temporary_outage", false, undefined, 0, { trx: "wrong_trx" }),
      ),
      verify: jest.fn(),
    })
    expect(await topUps.retrieveWalletTopUp(w3.id)).toMatchObject({
      issuance_state: "review",
      active_unresolved: true,
    })
  })

  it("handles 502 SEP_PAYMENT_ISSUANCE_FAILED on timeout/invalid issuance, same-key replay, and fresh replacement (TOPUP-11)", async () => {
    const customer = await createCustomer()
    const admissions = admissionService()
    const topUps = topUpService()
    const timeoutKey = `to_${randomUUID()}`

    const timeoutSpy = jest.spyOn(admissions, "createSepGatewayFixtures")
      .mockRejectedValueOnce(new SepGatewayError("unknown", undefined, "timeout"))
    try {
      const res = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: timeoutKey }),
      })
      expect(res.status).toBe(502)
      const body = await res.json()
      expect(body.code).toBe("SEP_PAYMENT_ISSUANCE_FAILED")
      expect(body.payment?.redirect_url).toBeUndefined()
      expect(body.top_up.status).toBe("failed")
    } finally {
      timeoutSpy.mockRestore()
    }

    // Same-key replay returns 502 without issuing a new link
    const replay = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: timeoutKey }),
    })
    expect(replay.status).toBe(502)
    expect((await replay.json()).code).toBe("SEP_PAYMENT_ISSUANCE_FAILED")

    // Deliberate fresh key for the same amount succeeds
    const freshKey = `fresh_${randomUUID()}`
    const freshRes = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: freshKey }),
    })
    expect(freshRes.status).toBe(200)
    const freshBody = await freshRes.json()
    expect(freshBody.payment.redirect_url).toBeTruthy()
    expect(await topUps.retrieveWalletTopUp(freshBody.top_up.id)).toMatchObject({ active_unresolved: true })

    // Lost Store response replay with same key returns 409 SEP_PAYMENT_ATTEMPT_BLOCKED without issuing a 2nd link
    const lostReplay = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: freshKey }),
    })
    expect(lostReplay.status).toBe(409)
    expect(await lostReplay.json()).toMatchObject({
      code: "SEP_PAYMENT_ATTEMPT_BLOCKED",
      attempt_id: freshBody.top_up.id,
      retry_wait_seconds: expect.any(Number),
    })
  })

  it("maps -3/-7/102 negative outcomes, reversal conflicts on credited top-ups, and Admin recheck/Mark as unpaid eligibility (TOPUP-12/13)", async () => {
    const topUps = topUpService()
    const admissions = admissionService()
    const admin = await createAdminUser()
    const resolutionRole = await createRoleWithPolicies(`wtu-neg-${randomUUID()}`, [
      WALLET_TOP_UP_RESOLUTION_POLICY_KEY,
    ])
    await grantUserRoles(admin.id, [resolutionRole.id])

    for (const [state, expectedStatus, expectedReason] of [
        [-3, "cancelled", "payment_cancelled"],
        [-7, "failed", "payment_verify_expired"],
        [102, "failed", "payment_unpaid_closed"],
      ] as const) {
        const customer = await createCustomer()
        const init = await (await storeFetch("/store/wallet/top-up/initiate", customer.token, {
          method: "POST",
          body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `neg_${state}_${randomUUID()}` }),
        })).json()
        const attempt = await topUps.retrieveWalletTopUp(init.top_up.id)
        const trx = attempt.gateway_transaction_id!
        await reconcileWalletSepTopUp(app.container, attempt.id, attempt.next_check_at!, {
          inquire: async () => ({ trx, amount: AMOUNT, terminal: null, status: 0, state }),
          verify: jest.fn(),
        })
        expect(await topUps.retrieveWalletTopUp(attempt.id)).toMatchObject({
          status: expectedStatus,
          issuance_state: "terminal_unpaid",
          failure_reason: expectedReason,
          active_unresolved: false,
          gateway_evidence: { state },
        })
      }

      // Admin Recheck Inquiry-only (no Verify, keeps 99 in review) and Mark as unpaid eligibility on open vs closed
      const revCustomer = await createCustomer()
      const revInit = await (await storeFetch("/store/wallet/top-up/initiate", revCustomer.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `rev_${randomUUID()}` }),
      })).json()
      const revId = revInit.top_up.id
      const revTrx = revInit.payment.trx as string
      await admissions.updateSepGatewayFixtures({ id: revTrx, paid_at: new Date() })
      await topUps.updateWalletTopUps({ id: revId, issuance_state: "review", status: "processing", next_check_at: null })

      const verifySpy = jest.spyOn(admissions, "updateSepGatewayFixtures")
      const recheckRes = await adminFetch(`/admin/wallet-top-ups/${revId}/original-resolution`, admin.token, {
        method: "POST",
        body: JSON.stringify({ action: "recheck" }),
      })
      expect(recheckRes.status).toBe(200)
      expect(await recheckRes.json()).toMatchObject({ outcome: "response", state: 99 })
      expect(verifySpy).not.toHaveBeenCalled()
      verifySpy.mockRestore()
      expect(await topUps.retrieveWalletTopUp(revId)).toMatchObject({ issuance_state: "review", active_unresolved: true })

      const elig99 = await adminFetch(`/admin/wallet-top-ups/${revId}/original-resolution`, admin.token)
      expect(await elig99.json()).toMatchObject({
        has_resolution_permission: true,
        has_approve_permission: false,
        is_open_review: true,
        can_recheck: true,
        can_approve: false,
        can_mark_unpaid: false,
        eligible_evidence_call_id: null,
      })

      await topUps.updateWalletTopUps({ id: revId, issuance_state: "terminal_unpaid", status: "failed", active_unresolved: false })
      const eligClosed = await adminFetch(`/admin/wallet-top-ups/${revId}/original-resolution`, admin.token)
      expect(await eligClosed.json()).toMatchObject({
        has_resolution_permission: true,
        has_approve_permission: false,
        is_open_review: false,
        can_recheck: true,
        can_approve: false,
        can_mark_unpaid: false,
        eligible_evidence_call_id: null,
      })
  })

  it("enforces wallet callback replay, altered query fields, cross-flow denial, and job overlap safety (TOPUP-14)", async () => {
    const customer = await createCustomer()
    const admissions = admissionService()
    const topUps = topUpService()
    const storeCredit = storeCreditService()

    // Cross-flow checkout trx on wallet callback returns 404
    const checkoutTrx = `sepfx_CK${randomUUID().replace(/-/g, "").slice(0, 8)}`
    await admissions.claimSepTransaction({
      namespace: "fixture",
      gateway_transaction_id: checkoutTrx,
      purpose: "checkout",
      attempt_id: `ckad_${randomUUID()}`,
    })
    expect((await fetch(`${app.baseUrl}/payment/wallet/sep/callback?trx=${checkoutTrx}`, { redirect: "manual" })).status).toBe(404)

    const init = await (await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `cb_${randomUUID()}` }),
    })).json()
    const topUpId = init.top_up.id
    const trx = init.payment.trx as string
    await admissions.updateSepGatewayFixtures({ id: trx, paid_at: new Date(), verified_at: new Date() })

    const eventBus = app.container.resolve(Modules.EVENT_BUS)
    const emitSpy = jest.spyOn(eventBus, "emit")
    const cb1 = `${app.baseUrl}/payment/wallet/sep/callback?trx=${trx}&status=0&state_code=-3&tampered=1`
    const cb2 = `${app.baseUrl}/payment/wallet/sep/callback?trx=${trx}&amount=1`
    const [r1, r2] = await Promise.all([
      fetch(cb1, { redirect: "manual" }),
      fetch(cb2, { redirect: "manual" }),
      reconcileFixtureWalletSep(app.container, topUpId, new Date(Date.now() + 1_000)),
    ])
    expect([r1.status, r2.status]).toEqual([302, 302])
    const cbEvents = emitSpy.mock.calls.filter(([e]) => !Array.isArray(e) && e.name === "sep.wallet-top-up.callback-received")
    expect(cbEvents).toHaveLength(1)
    emitSpy.mockRestore()

    const settled = await awaitCredit(topUpId)
    expect(settled).toMatchObject({ status: "succeeded", issuance_state: "credited", inquiry_slots_completed: 1 })
    const [account] = await storeCredit.listStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
    expect(await storeCredit.listAccountTransactions({ account_id: account.id })).toHaveLength(1)

    // Duplicate event delivery and post-settlement replay cannot reopen or double-credit
    expect(await signalWalletSepTopUp(app.container, trx, true, new Date())).toMatchObject({ id: topUpId, dispatch: false })
    expect((await fetch(cb1, { redirect: "manual" })).status).toBe(302)
    expect(await topUps.retrieveWalletTopUp(topUpId)).toMatchObject({ status: "succeeded", inquiry_slots_completed: 1 })
    expect(await storeCredit.listAccountTransactions({ account_id: account.id })).toHaveLength(1)
  })

  it("enforces the callback-based 30-minute Verify window, suppression-to-Inquiry, missing callback review, replay immutability, and exact call order (TOPUP-7)", async () => {
    const topUps = topUpService()
    const storeCredit = storeCreditService()

    const createAttempt = async () => {
      const customer = await createCustomer()
      const init = await (await storeFetch("/store/wallet/top-up/initiate", customer.token, {
        method: "POST",
        body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `topup7_${randomUUID()}` }),
      })).json()
      const row = await topUps.retrieveWalletTopUp(init.top_up.id)
      return { customer, row, id: row.id, trx: row.gateway_transaction_id! }
    }

    // 1. Before callback + 30m (-1ms) without paid_at -> Inquiry -> Verify in one slot -> credited (1 credit, hold released)
    const beforeCase = await createAttempt()
    const cb1 = new Date(beforeCase.row.link_issued_at!.getTime() + 30_000)
    const tBefore = new Date(cb1.getTime() + 30 * 60_000 - 1)
    await topUps.updateWalletTopUps({ id: beforeCase.id, callback_received_at: cb1, next_check_at: tBefore })
    const calls1: string[] = []
    await reconcileWalletSepTopUp(app.container, beforeCase.id, tBefore, {
      inquire: async () => {
        calls1.push(`inquire:${beforeCase.trx}`)
        return { trx: beforeCase.trx, amount: AMOUNT, terminal: null, status: 0, state: 99 }
      },
      verify: async (trx) => {
        calls1.push(`verify:${trx}`)
        return { trx, amount: AMOUNT, terminal: null, status: 1, state: 100 }
      },
    }, () => tBefore)
    expect(calls1).toEqual([`inquire:${beforeCase.trx}`, `verify:${beforeCase.trx}`])
    expect(await topUps.retrieveWalletTopUp(beforeCase.id)).toMatchObject({
      issuance_state: "credited", status: "succeeded", active_unresolved: false, inquiry_slots_completed: 1,
      store_credit_transaction_id: expect.any(String),
    })
    const [acc1] = await storeCredit.listStoreCreditAccounts({ customer_id: beforeCase.customer.id, currency_code: "irr" })
    expect(await storeCredit.listAccountTransactions({ account_id: acc1.id })).toHaveLength(1)

    // 2. Duplicate callbacks (sequential + concurrent) do NOT reset callback_received_at or extend 30m deadline;
    //    at exactly cb + 30m and after cb + 30m, Verify is suppressed and post-deadline -7 / 100 outcomes apply.
    for (const [offsetMs, postState] of [[0, -7], [1, 100]] as const) {
      const caseRow = await createAttempt()
      const firstCbAt = new Date(caseRow.row.link_issued_at!.getTime() + 20_000)
      await signalWalletSepTopUp(app.container, caseRow.trx, true, firstCbAt)
      const cbPath = `${app.baseUrl}/payment/wallet/sep/callback?trx=${caseRow.trx}`
      const replays = await Promise.all([
        fetch(cbPath, { redirect: "manual" }),
        fetch(cbPath, { redirect: "manual" }),
      ])
      expect(replays.map((r) => r.status)).toEqual([302, 302])
      expect((await topUps.retrieveWalletTopUp(caseRow.id)).callback_received_at).toEqual(firstCbAt)

      const boundaryNow = new Date(firstCbAt.getTime() + 30 * 60_000 + offsetMs)
      await topUps.updateWalletTopUps({ id: caseRow.id, next_check_at: boundaryNow })
      const seq: string[] = []
      const adapter = {
        inquire: jest.fn(async () => {
          seq.push(`inquire:${caseRow.trx}`)
          if (seq.length === 1) return { trx: caseRow.trx, amount: AMOUNT, terminal: null, status: 0, state: 99 }
          return postState === -7
            ? { trx: caseRow.trx, amount: AMOUNT, terminal: null, status: 0, state: -7 }
            : { trx: caseRow.trx, amount: AMOUNT, terminal: null, status: 1, state: 100 }
        }),
        verify: jest.fn(async (trx: string) => {
          seq.push(`verify:${trx}`)
          return { trx, amount: AMOUNT, terminal: null, status: 1, state: 100 }
        }),
      }
      await reconcileWalletSepTopUp(app.container, caseRow.id, boundaryNow, adapter, () => boundaryNow)
      expect(seq).toEqual([`inquire:${caseRow.trx}`])
      expect(adapter.verify).not.toHaveBeenCalled()
      const mid = await topUps.retrieveWalletTopUp(caseRow.id)
      expect(mid).toMatchObject({
        issuance_state: "issued",
        status: "pending",
        active_unresolved: true,
        inquiry_slots_completed: 1,
        next_check_at: new Date(boundaryNow.getTime() + 15_000),
      })
      expect(await storeCredit.listStoreCreditAccounts({ customer_id: caseRow.customer.id, currency_code: "irr" })).toHaveLength(0)

      await reconcileWalletSepTopUp(app.container, caseRow.id, mid.next_check_at!, adapter, () => mid.next_check_at!)
      expect(seq).toEqual([`inquire:${caseRow.trx}`, `inquire:${caseRow.trx}`])
      expect(adapter.verify).not.toHaveBeenCalled()
      const done = await topUps.retrieveWalletTopUp(caseRow.id)
      if (postState === -7) {
        expect(done).toMatchObject({
          issuance_state: "terminal_unpaid", status: "failed", failure_reason: "payment_verify_expired",
          active_unresolved: false, inquiry_slots_completed: 2, store_credit_transaction_id: null,
        })
        expect(await storeCredit.listStoreCreditAccounts({ customer_id: caseRow.customer.id, currency_code: "irr" })).toHaveLength(0)
      } else {
        expect(done).toMatchObject({
          issuance_state: "credited", status: "succeeded", active_unresolved: false,
          inquiry_slots_completed: 2, store_credit_transaction_id: expect.any(String),
        })
        const [acc] = await storeCredit.listStoreCreditAccounts({ customer_id: caseRow.customer.id, currency_code: "irr" })
        expect(await storeCredit.listAccountTransactions({ account_id: acc.id })).toHaveLength(1)
      }
    }

    // 3. Missing callback_received_at: state 99 goes to review without Verify; conclusive 100/101 and -7 still apply
    const missingCb99 = await createAttempt()
    const verifyMissingSpy = jest.fn()
    await reconcileWalletSepTopUp(app.container, missingCb99.id, missingCb99.row.next_check_at!, {
      inquire: async () => ({ trx: missingCb99.trx, amount: AMOUNT, terminal: null, status: 0, state: 99, paid_at: new Date() }),
      verify: verifyMissingSpy,
    })
    expect(verifyMissingSpy).not.toHaveBeenCalled()
    expect(await topUps.retrieveWalletTopUp(missingCb99.id)).toMatchObject({
      issuance_state: "review", status: "processing", active_unresolved: true,
      callback_received_at: null, next_check_at: null, store_credit_transaction_id: null,
    })

    const missingCbPaid = await createAttempt()
    await reconcileWalletSepTopUp(app.container, missingCbPaid.id, missingCbPaid.row.next_check_at!, {
      inquire: async () => ({ trx: missingCbPaid.trx, amount: AMOUNT, terminal: null, status: 1, state: 101 }),
      verify: verifyMissingSpy,
    })
    expect(verifyMissingSpy).not.toHaveBeenCalled()
    expect(await topUps.retrieveWalletTopUp(missingCbPaid.id)).toMatchObject({
      issuance_state: "credited", status: "succeeded", active_unresolved: false, store_credit_transaction_id: expect.any(String),
    })

    const missingCbExpired = await createAttempt()
    await reconcileWalletSepTopUp(app.container, missingCbExpired.id, missingCbExpired.row.next_check_at!, {
      inquire: async () => ({ trx: missingCbExpired.trx, amount: AMOUNT, terminal: null, status: 0, state: -7 }),
      verify: verifyMissingSpy,
    })
    expect(verifyMissingSpy).not.toHaveBeenCalled()
    expect(await topUps.retrieveWalletTopUp(missingCbExpired.id)).toMatchObject({
      issuance_state: "terminal_unpaid", status: "failed", failure_reason: "payment_verify_expired",
      active_unresolved: false, store_credit_transaction_id: null,
    })

    // 4. Deadline crossed BETWEEN Inquiry returning 99 and Verify dispatch:
    //    (a) Remaining slot budget (slot 1): suppresses Verify, no immediate Inquiry, preserves backoff, next Inquiry (101)
    const crossRem = await createAttempt()
    const cbRem = new Date(crossRem.row.link_issued_at!.getTime() + 10_000)
    const boundaryRem = new Date(cbRem.getTime() + 30 * 60_000)
    await topUps.updateWalletTopUps({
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
        if (remSeq.length === 1) return { trx: crossRem.trx, amount: AMOUNT, terminal: null, status: 0, state: 99 }
        return { trx: crossRem.trx, amount: AMOUNT, terminal: null, status: 1, state: 101 }
      }),
      verify: jest.fn(async (trx: string) => {
        remSeq.push(`verify:${trx}`)
        return { trx, amount: AMOUNT, terminal: null, status: 1, state: 100 }
      }),
    }
    await reconcileWalletSepTopUp(app.container, crossRem.id, new Date(boundaryRem.getTime() - 1), remAdapter, remClock)
    expect(remSeq).toEqual([`inquire:${crossRem.trx}`])
    expect(remAdapter.verify).not.toHaveBeenCalled()
    const afterCrossRem = await topUps.retrieveWalletTopUp(crossRem.id)
    expect(afterCrossRem).toMatchObject({
      issuance_state: "issued",
      status: "pending",
      active_unresolved: true,
      inquiry_slots_completed: 1,
      next_check_at: new Date(boundaryRem.getTime() + 25_000),
    })
    expect(await topUps.listWalletTopUpDiscrepancyReviews({ top_up_id: crossRem.id })).toHaveLength(0)

    await reconcileWalletSepTopUp(app.container, crossRem.id, afterCrossRem.next_check_at!, remAdapter, () => afterCrossRem.next_check_at!)
    expect(remSeq).toEqual([`inquire:${crossRem.trx}`, `inquire:${crossRem.trx}`])
    expect(remAdapter.verify).not.toHaveBeenCalled()
    expect(await topUps.retrieveWalletTopUp(crossRem.id)).toMatchObject({
      issuance_state: "credited", status: "succeeded", active_unresolved: false, inquiry_slots_completed: 2,
      store_credit_transaction_id: expect.any(String),
    })
    const [remAcc] = await storeCredit.listStoreCreditAccounts({ customer_id: crossRem.customer.id, currency_code: "irr" })
    expect(await storeCredit.listAccountTransactions({ account_id: remAcc.id })).toHaveLength(1)

    //    (b) Exhausted slot budget (slot 3): suppresses Verify, no immediate Inquiry, routes to review with hold retained
    const crossExh = await createAttempt()
    const cbExh = new Date(crossExh.row.link_issued_at!.getTime() + 10_000)
    const boundaryExh = new Date(cbExh.getTime() + 30 * 60_000)
    await topUps.updateWalletTopUps({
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
      inquire: jest.fn(async () => ({ trx: crossExh.trx, amount: AMOUNT, terminal: null, status: 0, state: 99 })),
      verify: jest.fn(),
    }
    await reconcileWalletSepTopUp(app.container, crossExh.id, new Date(boundaryExh.getTime() - 1), exhAdapter, exhClock)
    expect(exhAdapter.inquire).toHaveBeenCalledTimes(1)
    expect(exhAdapter.verify).not.toHaveBeenCalled()
    expect(await topUps.retrieveWalletTopUp(crossExh.id)).toMatchObject({
      issuance_state: "review",
      status: "processing",
      active_unresolved: true,
      inquiry_slots_completed: 3,
      next_check_at: null,
      store_credit_transaction_id: null,
    })
    expect(await topUps.listWalletTopUpDiscrepancyReviews({ top_up_id: crossExh.id })).toHaveLength(1)

    // 5. Ambiguous Verify (connection loss) inside window -> next slot at +15s re-inquires same trx -> repeat 99 triggers Verify
    const ambigCase = await createAttempt()
    const cbAmbig = new Date(ambigCase.row.link_issued_at!.getTime() + 15_000)
    const tSlot1 = new Date(cbAmbig.getTime() + 60_000)
    await topUps.updateWalletTopUps({ id: ambigCase.id, callback_received_at: cbAmbig, next_check_at: tSlot1 })
    const ambigSeq: string[] = []
    const ambigAdapter = {
      inquire: jest.fn(async (row: { gateway_transaction_id: string | null }) => {
        ambigSeq.push(`inquire:${row.gateway_transaction_id}`)
        return { trx: ambigCase.trx, amount: AMOUNT, terminal: null, status: 0, state: 99 }
      }),
      verify: jest.fn(async (trx: string) => {
        ambigSeq.push(`verify:${trx}`)
        if (ambigSeq.filter((s) => s.startsWith("verify:")).length === 1) {
          throw new SepGatewayError("unknown", undefined, "connection")
        }
        return { trx, amount: AMOUNT, terminal: null, status: 1, state: 100 }
      }),
    }
    await reconcileWalletSepTopUp(app.container, ambigCase.id, tSlot1, ambigAdapter, () => tSlot1)
    const afterSlot1 = await topUps.retrieveWalletTopUp(ambigCase.id)
    expect(afterSlot1.inquiry_slots_completed).toBe(1)
    expect(afterSlot1.next_check_at!.getTime() - tSlot1.getTime()).toBe(Math.max(15_000, ambigCase.row.link_expires_at!.getTime() + 60_000 - tSlot1.getTime()))
    await reconcileWalletSepTopUp(app.container, ambigCase.id, afterSlot1.next_check_at!, ambigAdapter, () => afterSlot1.next_check_at!)
    expect(ambigSeq).toEqual([
      `inquire:${ambigCase.trx}`,
      `verify:${ambigCase.trx}`,
      `inquire:${ambigCase.trx}`,
      `verify:${ambigCase.trx}`,
    ])
    expect(await topUps.retrieveWalletTopUp(ambigCase.id)).toMatchObject({
      issuance_state: "credited", status: "succeeded", active_unresolved: false, inquiry_slots_completed: 2,
      store_credit_transaction_id: expect.any(String),
    })
  })

  const storefrontBrowser = process.env.SEP_STOREFRONT_PLAYWRIGHT_MODULE
  const browserTest = storefrontBrowser ? it : it.skip
  browserTest("completes authenticated wallet SEP top-up through the real Storefront and refreshes balance/history", async () => {
    const customer = await createCustomer()
    const initial = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `browser_blocked_${randomUUID()}` }),
    })
    expect(initial.status).toBe(200)
    const { top_up: prior } = await initial.json()
    const original = await topUpService().retrieveWalletTopUp(prior.id)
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
        await page.getByText(/پرداخت قبلی تا .* ثانیه دیگر بررسی می‌شود/).waitFor()
        expect(new URL(page.url()).pathname).toBe("/account/wallet")
        expect(await amountInput.inputValue()).toBe("15,000")

        await reconcileFixtureWalletSep(app.container, original.id, original.next_check_at!)
        await submitButton.click()
        try {
          await page.waitForURL(/\/payment\/wallet\/sep\/fixture\/sepfx_/, { timeout: 20_000, waitUntil: "domcontentloaded" })
        } catch (err) {
          const bodyText = await page.locator("body").innerText().catch(() => "")
          throw new Error(`Did not redirect from ${page.url()} events=${JSON.stringify(events.slice(-15))}: ${bodyText.slice(-800)} (${String(err)})`)
        }
        await page.getByRole("button", { name: /Pay wallet top-up/i }).click()
        await page.waitForURL(/\/payment-result\?type=wallet_top_up&top_up_id=wtu_/, { waitUntil: "domcontentloaded" })

        const resultUrl = new URL(page.url())
        expect(resultUrl.origin).toBe(origin)
        expect(resultUrl.pathname).toBe("/payment-result")
        const topUpId = resultUrl.searchParams.get("top_up_id")!
        await reconcileFixtureWalletSep(app.container, topUpId, new Date())
        await page.reload({ waitUntil: "domcontentloaded" })
        await page.getByText("شارژ کیف پول موفق بود").waitFor()
        await page.getByRole("link", { name: "مشاهده کیف پول" }).click()
        await page.waitForURL(/\/account\/wallet/, { waitUntil: "domcontentloaded" })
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

  it("enforces Medusa RBAC roles, Super Admin approve exclusivity, same-session grant/revoke, and policy isolation (TOPUP-15/16/17)", async () => {
    const topUps = topUpService()
    const admissions = admissionService()
    const storeCredit = storeCreditService()
    const rbacService = app.container.resolve(Modules.RBAC)

    // TOPUP-15: Policy is registered, assignable by Super Admin, and sync is idempotent.
    const policyMap = await policyIdsForKeys([WALLET_TOP_UP_RESOLUTION_POLICY_KEY])
    const walletPolicyId = policyMap.get(WALLET_TOP_UP_RESOLUTION_POLICY_KEY)
    expect(walletPolicyId).toBeTruthy()
    await rbacService.syncRegisteredPolicies()
    await rbacService.syncRegisteredPolicies()
    expect((await policyIdsForKeys([WALLET_TOP_UP_RESOLUTION_POLICY_KEY])).get(WALLET_TOP_UP_RESOLUTION_POLICY_KEY)).toBe(walletPolicyId)

    const ordinaryOpsRole = await createRoleWithPolicies(`OrdinaryOps-${randomUUID()}`, [
      "order:read",
      "product:read",
    ])
    const adjustmentOnlyRole = await createRoleWithPolicies(`WalletAdjOnly-${randomUUID()}`, [
      "order:read",
      "product:read",
      WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY,
    ])
    const operatorRole = await createRoleWithPolicies(`WalletResOps-${randomUUID()}`, [
      "order:read",
      "product:read",
    ])

    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "sa")
    const ordinaryAdmin = await createEmailPassAdminSession([ordinaryOpsRole.id], "ordinary")
    const adjustmentAdmin = await createEmailPassAdminSession([adjustmentOnlyRole.id], "adjust")
    const walletOperator = await createEmailPassAdminSession([operatorRole.id], "wallet-op")

    // Confirm policy appears in Medusa assignable policies endpoint for Super Admin (both filtered and unpaginated)
    const assignableRes = await sessionFetch(
      `/admin/rbac/policies/assignable?q=${encodeURIComponent(WALLET_TOP_UP_RESOLUTION_POLICY_KEY)}`,
      superAdmin.cookie,
    )
    expect(assignableRes.status).toBe(200)
    const assignableBody = (await assignableRes.json()) as { policies: Array<{ id: string; key: string }> }
    expect(assignableBody.policies.some((p) => p.id === walletPolicyId && p.key === WALLET_TOP_UP_RESOLUTION_POLICY_KEY)).toBe(true)

    const unpaginatedAssignableRes = await sessionFetch("/admin/rbac/policies/assignable", superAdmin.cookie)
    expect(unpaginatedAssignableRes.status).toBe(200)
    const unpaginatedAssignableBody = (await unpaginatedAssignableRes.json()) as { policies: Array<{ id: string; key: string }> }
    expect(unpaginatedAssignableBody.policies.some((p) => p.id === walletPolicyId && p.key === WALLET_TOP_UP_RESOLUTION_POLICY_KEY)).toBe(true)

    // Grant wallet policy to operatorRole via Admin RBAC endpoint while walletOperator already holds an active session
    const grantRes = await sessionFetch(`/admin/rbac/roles/${operatorRole.id}/policies`, superAdmin.cookie, {
      method: "POST",
      body: JSON.stringify({ policies: [walletPolicyId] }),
    })
    expect(grantRes.status).toBe(200)

    const oldLegacyResolutionOps = process.env.SEP_WALLET_TOP_UP_RESOLUTION_OPERATOR_IDS
    process.env.SEP_WALLET_TOP_UP_RESOLUTION_OPERATOR_IDS = `${ordinaryAdmin.id},${adjustmentAdmin.id}`

    try {
      // Unrelated Admin access preserved for all roles
      for (const actor of [superAdmin, ordinaryAdmin, adjustmentAdmin, walletOperator]) {
        expect((await sessionFetch("/admin/orders?limit=1", actor.cookie)).status).toBe(200)
        expect((await sessionFetch("/admin/products?limit=1", actor.cookie)).status).toBe(200)
      }

      // Create 3 review attempts: (1) unpaid closed, (2) paid verified 100, (3) state 99 / unpaid later
      const makeReviewAttempt = async (mode: "unpaid" | "paid" | "pending99") => {
        const customer = await createCustomer()
        const init = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
          method: "POST",
          body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `rbac_${mode}_${randomUUID()}` }),
        })
        expect(init.status).toBe(200)
        const body = (await init.json()) as { top_up: { id: string }; payment: { trx: string } }
        const pastIssuedAt = new Date(Date.now() - 12 * 60_000)
        await topUps.updateWalletTopUps({
          id: body.top_up.id,
          issuance_state: "review",
          status: "processing",
          next_check_at: null,
          link_issued_at: pastIssuedAt,
          link_expires_at: new Date(pastIssuedAt.getTime() + 10 * 60_000),
        })
        if (mode === "unpaid") {
          await admissions.updateSepGatewayFixtures({ id: body.payment.trx, closed_at: new Date() })
        } else if (mode === "paid") {
          await admissions.updateSepGatewayFixtures({ id: body.payment.trx, paid_at: new Date(), verified_at: new Date() })
        } else {
          await admissions.updateSepGatewayFixtures({ id: body.payment.trx, paid_at: new Date() })
        }
        return { id: body.top_up.id, trx: body.payment.trx, customerId: customer.id }
      }

      const unpaidAttempt = await makeReviewAttempt("unpaid")
      const paidAttempt = await makeReviewAttempt("paid")
      const secondUnpaidAttempt = await makeReviewAttempt("unpaid")

      // 1. Ordinary admin without policy & adjustment-only admin: denied original resolution, independent adjustment grant
      for (const unauthorized of [ordinaryAdmin, adjustmentAdmin]) {
        const eligRes = await sessionFetch(`/admin/wallet-top-ups/${unpaidAttempt.id}/original-resolution`, unauthorized.cookie)
        expect(eligRes.status).toBe(200)
        expect(await eligRes.json()).toMatchObject({
          can_resolve: false,
          has_resolution_permission: false,
          has_approve_permission: false,
          can_recheck: false,
          can_approve: false,
          can_mark_unpaid: false,
          access_message: WALLET_RESOLUTION_PERMISSION_MESSAGE,
        })

        for (const payload of [
          { action: "recheck" },
          { action: "reject", decision_id: randomUUID(), evidence_call_id: "call_x", reason: "Unauthorized" },
        ]) {
          const postRes = await sessionFetch(`/admin/wallet-top-ups/${unpaidAttempt.id}/original-resolution`, unauthorized.cookie, {
            method: "POST",
            body: JSON.stringify(payload),
          })
          expect(postRes.status).toBe(403)
          expect(await postRes.json()).toEqual({ message: WALLET_RESOLUTION_PERMISSION_MESSAGE })
        }

        const approveRes = await sessionFetch(`/admin/wallet-top-ups/${paidAttempt.id}/original-resolution`, unauthorized.cookie, {
          method: "POST",
          body: JSON.stringify({ action: "approve", decision_id: randomUUID(), evidence_call_id: "call_x", reason: "Unauthorized" }),
        })
        expect(approveRes.status).toBe(403)
        expect(await approveRes.json()).toEqual({ message: WALLET_APPROVE_PERMISSION_MESSAGE })
      }

      // Adjustment-only admin still holds wallet discrepancy adjustments; wallet-resolution-only admin does not
      const adjList = await (await sessionFetch(`/admin/wallet-top-ups?q=${unpaidAttempt.id}`, adjustmentAdmin.cookie)).json()
      expect(adjList.can_adjust).toBe(true)
      const opList = await (await sessionFetch(`/admin/wallet-top-ups?q=${unpaidAttempt.id}`, walletOperator.cookie)).json()
      expect(opList.can_adjust).toBe(false)
      expect((await sessionFetch(`/admin/wallet-top-ups/${unpaidAttempt.id}/discrepancy-reviews`, walletOperator.cookie, {
        method: "POST",
        body: JSON.stringify({ discrepancy_key: `unauth_${randomUUID()}`, source: "admin_manual_review" }),
      })).status).toBe(403)

      // 2. Wallet-resolution-only admin (same session created BEFORE policy grant!):
      // Rechecks unpaidAttempt (Inquiry-only, no Verify, no financial effect) and marks unpaid
      const verifySpy = jest.spyOn(admissions, "updateSepGatewayFixtures")
      const opRecheckUnpaid = await sessionFetch(`/admin/wallet-top-ups/${unpaidAttempt.id}/original-resolution`, walletOperator.cookie, {
        method: "POST",
        body: JSON.stringify({ action: "recheck" }),
      })
      expect(opRecheckUnpaid.status).toBe(200)
      const unpaidEvidence = (await opRecheckUnpaid.json()) as { evidence_call_id: string; outcome: string; state: number }
      expect(unpaidEvidence).toMatchObject({ outcome: "response", state: 0 })
      expect(verifySpy).not.toHaveBeenCalled()
      verifySpy.mockRestore()

      const opEligUnpaid = await (await sessionFetch(`/admin/wallet-top-ups/${unpaidAttempt.id}/original-resolution`, walletOperator.cookie)).json()
      expect(opEligUnpaid).toMatchObject({
        can_resolve: true,
        has_resolution_permission: true,
        has_approve_permission: false,
        can_recheck: true,
        can_approve: false,
        can_mark_unpaid: true,
        eligible_evidence_call_id: unpaidEvidence.evidence_call_id,
        access_message: null,
      })

      const rejectDecisionId = randomUUID()
      const opMarkUnpaid = await sessionFetch(`/admin/wallet-top-ups/${unpaidAttempt.id}/original-resolution`, walletOperator.cookie, {
        method: "POST",
        body: JSON.stringify({
          action: "reject",
          decision_id: rejectDecisionId,
          evidence_call_id: unpaidEvidence.evidence_call_id,
          reason: "Confirmed unpaid via RBAC operator",
        }),
      })
      expect(opMarkUnpaid.status).toBe(204)

      const resolvedUnpaid = await topUps.retrieveWalletTopUp(unpaidAttempt.id)
      expect(resolvedUnpaid).toMatchObject({
        issuance_state: "terminal_unpaid",
        status: "failed",
        active_unresolved: false,
        store_credit_transaction_id: null,
        original_resolution: {
          action: "reject",
          actor_id: walletOperator.id,
          decision_id: rejectDecisionId,
          evidence_call_id: unpaidEvidence.evidence_call_id,
        },
      })
      expect(await storeCredit.listStoreCreditAccounts({ customer_id: unpaidAttempt.customerId, currency_code: "irr" })).toHaveLength(0)

      // Wallet-resolution-only admin on paidAttempt: recheck sees 100, yet can_approve stays false and direct approve returns 403
      const opRecheckPaid = await sessionFetch(`/admin/wallet-top-ups/${paidAttempt.id}/original-resolution`, walletOperator.cookie, {
        method: "POST",
        body: JSON.stringify({ action: "recheck" }),
      })
      expect(opRecheckPaid.status).toBe(200)
      const paidEvidence = (await opRecheckPaid.json()) as { evidence_call_id: string; state: number }
      expect(paidEvidence.state).toBe(100)
      expect(await topUps.retrieveWalletTopUp(paidAttempt.id)).toMatchObject({
        issuance_state: "review",
        active_unresolved: true,
      })
      expect(await storeCredit.listStoreCreditAccounts({ customer_id: paidAttempt.customerId, currency_code: "irr" })).toHaveLength(0)

      const opEligPaid = await (await sessionFetch(`/admin/wallet-top-ups/${paidAttempt.id}/original-resolution`, walletOperator.cookie)).json()
      expect(opEligPaid).toMatchObject({
        can_resolve: true,
        has_resolution_permission: true,
        has_approve_permission: false,
        can_recheck: true,
        can_approve: false,
        can_mark_unpaid: false,
        eligible_evidence_call_id: null,
      })

      const opApproveAttempt = await sessionFetch(`/admin/wallet-top-ups/${paidAttempt.id}/original-resolution`, walletOperator.cookie, {
        method: "POST",
        body: JSON.stringify({
          action: "approve",
          decision_id: randomUUID(),
          evidence_call_id: paidEvidence.evidence_call_id,
          reason: "Operator must not approve",
        }),
      })
      expect(opApproveAttempt.status).toBe(403)
      expect(await opApproveAttempt.json()).toEqual({ message: WALLET_APPROVE_PERMISSION_MESSAGE })

      // 3. Super Admin without explicit wallet policy assignment:
      // Operational eligibility & evidence checks still apply (409 without fresh operator Inquiry / mismatched state),
      // and valid paid evidence approves and settles 1 credit.
      expect((await sessionFetch(`/admin/wallet-top-ups/${secondUnpaidAttempt.id}/original-resolution`, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({
          action: "approve",
          decision_id: randomUUID(),
          evidence_call_id: "missing_evidence",
          reason: "No inquiry yet",
        }),
      })).status).toBe(409)

      await topUps.updateWalletTopUpGatewayCalls({
        id: paidEvidence.evidence_call_id,
        requested_at: new Date(Date.now() - 15_001),
      })

      const saRecheckPaid = await sessionFetch(`/admin/wallet-top-ups/${paidAttempt.id}/original-resolution`, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ action: "recheck" }),
      })
      expect(saRecheckPaid.status).toBe(200)
      const saPaidEvidence = (await saRecheckPaid.json()) as { evidence_call_id: string; state: number }
      expect(saPaidEvidence.state).toBe(100)

      const saEligPaid = await (await sessionFetch(`/admin/wallet-top-ups/${paidAttempt.id}/original-resolution`, superAdmin.cookie)).json()
      expect(saEligPaid).toMatchObject({
        can_resolve: true,
        has_resolution_permission: true,
        has_approve_permission: true,
        can_recheck: true,
        can_approve: true,
        can_mark_unpaid: false,
        eligible_evidence_call_id: saPaidEvidence.evidence_call_id,
      })

      // Super Admin cannot reject when evidence is paid 100
      expect((await sessionFetch(`/admin/wallet-top-ups/${paidAttempt.id}/original-resolution`, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({
          action: "reject",
          decision_id: randomUUID(),
          evidence_call_id: saPaidEvidence.evidence_call_id,
          reason: "Must fail paid guard",
        }),
      })).status).toBe(409)

      const saApprove = await sessionFetch(`/admin/wallet-top-ups/${paidAttempt.id}/original-resolution`, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({
          action: "approve",
          decision_id: randomUUID(),
          evidence_call_id: saPaidEvidence.evidence_call_id,
          reason: "Super Admin approved verified 100",
        }),
      })
      expect(saApprove.status).toBe(204)
      expect(await topUps.retrieveWalletTopUp(paidAttempt.id)).toMatchObject({
        status: "succeeded",
        issuance_state: "credited",
        active_unresolved: false,
      })
      const [paidAcc] = await storeCredit.listStoreCreditAccounts({
        customer_id: paidAttempt.customerId,
        currency_code: "irr",
      })
      expect(paidAcc).toBeDefined()
      expect(await storeCredit.listAccountTransactions({ account_id: paidAcc.id })).toHaveLength(1)

      // 4. Revoke policy via Admin RBAC endpoint and verify immediate denial on the NEXT request with the SAME signed-in session
      const revokeRes = await sessionFetch(
        `/admin/rbac/roles/${operatorRole.id}/policies/${walletPolicyId}`,
        superAdmin.cookie,
        { method: "DELETE" },
      )
      expect(revokeRes.status).toBe(200)

      const revokedElig = await sessionFetch(`/admin/wallet-top-ups/${secondUnpaidAttempt.id}/original-resolution`, walletOperator.cookie)
      expect(revokedElig.status).toBe(200)
      expect(await revokedElig.json()).toMatchObject({
        can_resolve: false,
        has_resolution_permission: false,
        has_approve_permission: false,
        can_recheck: false,
        can_approve: false,
        can_mark_unpaid: false,
        access_message: WALLET_RESOLUTION_PERMISSION_MESSAGE,
      })
      const revokedRecheck = await sessionFetch(`/admin/wallet-top-ups/${secondUnpaidAttempt.id}/original-resolution`, walletOperator.cookie, {
        method: "POST",
        body: JSON.stringify({ action: "recheck" }),
      })
      expect(revokedRecheck.status).toBe(403)
      expect(await revokedRecheck.json()).toEqual({ message: WALLET_RESOLUTION_PERMISSION_MESSAGE })
      const revokedReject = await sessionFetch(`/admin/wallet-top-ups/${secondUnpaidAttempt.id}/original-resolution`, walletOperator.cookie, {
        method: "POST",
        body: JSON.stringify({
          action: "reject",
          decision_id: randomUUID(),
          evidence_call_id: unpaidEvidence.evidence_call_id,
          reason: "Should be denied after revoke",
        }),
      })
      expect(revokedReject.status).toBe(403)
      expect(await revokedReject.json()).toEqual({ message: WALLET_RESOLUTION_PERMISSION_MESSAGE })
    } finally {
      if (oldLegacyResolutionOps === undefined) delete process.env.SEP_WALLET_TOP_UP_RESOLUTION_OPERATOR_IDS
      else process.env.SEP_WALLET_TOP_UP_RESOLUTION_OPERATOR_IDS = oldLegacyResolutionOps
    }
  })

  it("enforces Medusa RBAC wallet adjustment policy, role isolation, same-session grant/revoke, legacy inventory rehearsal, and ledger safety (TOPUP-18/19/20)", async () => {
    const topUps = topUpService()
    const storeCredit = storeCreditService()
    const rbacService = app.container.resolve(Modules.RBAC)
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)

    // TOPUP-18: Policy is registered, assignable by Super Admin, idempotent on re-sync, and does not alter existing roles.
    const policyMap = await policyIdsForKeys([
      WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY,
      WALLET_TOP_UP_RESOLUTION_POLICY_KEY,
    ])
    const adjustmentPolicyId = policyMap.get(WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY)
    const resolutionPolicyId = policyMap.get(WALLET_TOP_UP_RESOLUTION_POLICY_KEY)
    expect(adjustmentPolicyId).toBeTruthy()
    expect(resolutionPolicyId).toBeTruthy()

    const existingOrdinaryRole = await createRoleWithPolicies(`PreExistingOrdinary-${randomUUID()}`, [
      "order:read",
      "product:read",
    ])
    const preExistingAdmin = await createEmailPassAdminSession([existingOrdinaryRole.id], "preexisting")

    await rbacService.syncRegisteredPolicies()
    await rbacService.syncRegisteredPolicies()
    expect(
      (await policyIdsForKeys([WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY])).get(
        WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY,
      ),
    ).toBe(adjustmentPolicyId)

    const { data: preExistingAfterSync } = await query.graph({
      entity: "user",
      fields: ["id", "rbac_roles.id", "rbac_roles.policies.key"],
      filters: { id: preExistingAdmin.id },
    })
    const postSyncRoleIds = (preExistingAfterSync?.[0]?.rbac_roles ?? []).map((r: { id: string }) => r.id)
    const postSyncPolicyKeys = (preExistingAfterSync?.[0]?.rbac_roles ?? []).flatMap(
      (r: { policies?: Array<{ key: string }> }) => (r.policies ?? []).map((p) => p.key),
    )
    expect(postSyncRoleIds).toEqual([existingOrdinaryRole.id])
    expect(postSyncPolicyKeys).not.toContain(WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY)

    const superAdmin = await createEmailPassAdminSession(["role_super_admin"], "adj-sa")
    const recheckRole = await createRoleWithPolicies(`RecheckOnly-${randomUUID()}`, [
      "order:read",
      WALLET_TOP_UP_RESOLUTION_POLICY_KEY,
    ])
    const recheckOnlyAdmin = await createEmailPassAdminSession([recheckRole.id], "adj-recheck-only")
    const toggleRole = await createRoleWithPolicies(`AdjToggle-${randomUUID()}`, [
      "order:read",
      "product:read",
    ])
    const toggleAdmin = await createEmailPassAdminSession([toggleRole.id], "adj-toggle")
    const unprivilegedRole = await createRoleWithPolicies(`AdjNone-${randomUUID()}`, [
      "order:read",
    ])
    const unprivilegedAdmin = await createEmailPassAdminSession([unprivilegedRole.id], "adj-none")

    // Confirm policy appears in Medusa assignable policies endpoint (filtered and unpaginated)
    const assignableRes = await sessionFetch(
      `/admin/rbac/policies/assignable?q=${encodeURIComponent(WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY)}`,
      superAdmin.cookie,
    )
    expect(assignableRes.status).toBe(200)
    const assignableBody = (await assignableRes.json()) as { policies: Array<{ id: string; key: string }> }
    expect(
      assignableBody.policies.some(
        (p) => p.id === adjustmentPolicyId && p.key === WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY,
      ),
    ).toBe(true)

    const allAssignableRes = await sessionFetch("/admin/rbac/policies/assignable", superAdmin.cookie)
    expect(allAssignableRes.status).toBe(200)
    const allAssignableBody = (await allAssignableRes.json()) as { policies: Array<{ id: string; key: string }> }
    expect(
      allAssignableBody.policies.some(
        (p) => p.id === adjustmentPolicyId && p.key === WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY,
      ),
    ).toBe(true)

    // Seed two settled SEP wallet top-ups with 100,000 IRR original credit each.
    const seedSettledTopUp = async () => {
      const customer = await createCustomer()
      const init = await storeFetch("/store/wallet/top-up/initiate", customer.token, {
        method: "POST",
        body: JSON.stringify({ amount: 100_000, method: "sep", idempotency_key: `rbac_adj_${randomUUID()}` }),
      })
      expect(init.status).toBe(200)
      const { top_up: topUp, payment } = await init.json()
      await fetch(`${app.baseUrl}/payment/wallet/sep/fixture/${payment.trx}`, { method: "POST", redirect: "manual" })
      await signalWalletSepTopUp(app.container, payment.trx, true, new Date())
      await reconcileFixtureWalletSep(app.container, topUp.id, (await topUps.retrieveWalletTopUp(topUp.id)).next_check_at!)
      const settled = await topUps.retrieveWalletTopUp(topUp.id)
      expect(settled.status).toBe("succeeded")
      return settled
    }

    const topUpA = await seedSettledTopUp()
    const topUpB = await seedSettledTopUp()
    const originalCreditA = topUpA.store_credit_transaction_id!
    const originalCreditB = topUpB.store_credit_transaction_id!

    // TOPUP-18 & TOPUP-20: Legacy WALLET_ADJUSTMENT_OPERATOR_IDS env var is retired/ignored;
    // rehearse inventorying legacy IDs against live Medusa roles before removing legacy grants.
    const oldEnvAdjOps = process.env.WALLET_ADJUSTMENT_OPERATOR_IDS
    const oldEnvSepOps = process.env.SEP_EVIDENCE_OPERATOR_IDS
    const staleUserId = `usr_stale_${randomUUID().slice(0, 8)}`
    process.env.WALLET_ADJUSTMENT_OPERATOR_IDS = [
      superAdmin.id,
      toggleAdmin.id,
      unprivilegedAdmin.id,
      staleUserId,
    ].join(",")
    process.env.SEP_EVIDENCE_OPERATOR_IDS = unprivilegedAdmin.id

    try {
      const legacyIds = process.env.WALLET_ADJUSTMENT_OPERATOR_IDS.split(",").map((s) => s.trim()).filter(Boolean)
      const { data: inventoriedUsers } = await query.graph({
        entity: "user",
        fields: ["id", "email", "rbac_roles.id", "rbac_roles.name", "rbac_roles.policies.key"],
        filters: { id: legacyIds },
      })
      const userById = new Map(
        (inventoriedUsers ?? []).map((u: { id: string; rbac_roles?: Array<{ id: string; policies?: Array<{ key: string }> }> }) => [u.id, u]),
      )
      // Super Admin covered via *:*; toggleAdmin/unprivilegedAdmin lack adjustment grant; staleUserId missing in DB
      expect(
        userById.get(superAdmin.id)?.rbac_roles?.some((r) => r.policies?.some((p) => p.key === "*:*")),
      ).toBe(true)
      expect(
        userById.get(toggleAdmin.id)?.rbac_roles?.some((r) =>
          r.policies?.some((p) => p.key === WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY),
        ),
      ).toBe(false)
      expect(userById.has(staleUserId)).toBe(false)

      // Even with legacy env var populated, unprivilegedAdmin and toggleAdmin (before RBAC grant) are denied!
      for (const actor of [unprivilegedAdmin, recheckOnlyAdmin, toggleAdmin]) {
        const listRes = await sessionFetch(`/admin/wallet-top-ups?q=${topUpA.id}`, actor.cookie)
        expect(listRes.status).toBe(200)
        expect(await listRes.json()).toMatchObject({
          can_adjust: false,
          adjustment_access_message: WALLET_ADJUSTMENT_PERMISSION_MESSAGE,
        })

        const openDenied = await sessionFetch(`/admin/wallet-top-ups/${topUpA.id}/discrepancy-reviews`, actor.cookie, {
          method: "POST",
          body: JSON.stringify({ discrepancy_key: `denied_${randomUUID()}`, source: "admin_manual_review" }),
        })
        expect(openDenied.status).toBe(403)
        expect(await openDenied.json()).toEqual({ message: WALLET_ADJUSTMENT_PERMISSION_MESSAGE })
      }

      // Super Admin opens a review on topUpB without explicit policy assignment -> used to verify 403 on resolve too
      const saOpenB = await sessionFetch(`/admin/wallet-top-ups/${topUpB.id}/discrepancy-reviews`, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ discrepancy_key: "sa_open_b", source: "admin_manual_review", summary: "Pre-opened review" }),
      })
      expect(saOpenB.status).toBe(200)
      const reviewB = (await saOpenB.json()).review

      for (const actor of [unprivilegedAdmin, recheckOnlyAdmin, toggleAdmin]) {
        const resolveDenied = await sessionFetch(
          `/admin/wallet-top-ups/${topUpB.id}/discrepancy-reviews/${reviewB.id}/resolve`,
          actor.cookie,
          {
            method: "POST",
            body: JSON.stringify({
              decision_type: "no_adjustment",
              reason: "Must fail without adjustment policy",
              evidence_reference: "REF-DENY-1",
            }),
          },
        )
        expect(resolveDenied.status).toBe(403)
        expect(await resolveDenied.json()).toEqual({ message: WALLET_ADJUSTMENT_PERMISSION_MESSAGE })
      }

      // Grant wallet adjustment policy to toggleRole while toggleAdmin's session is already open!
      const grantRes = await sessionFetch(`/admin/rbac/roles/${toggleRole.id}/policies`, superAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ policies: [adjustmentPolicyId] }),
      })
      expect(grantRes.status).toBe(200)

      // Next request in SAME session sees can_adjust: true, adjustment_access_message: null
      const grantedList = await sessionFetch(`/admin/wallet-top-ups?q=${topUpA.id}`, toggleAdmin.cookie)
      expect(grantedList.status).toBe(200)
      expect(await grantedList.json()).toMatchObject({
        can_adjust: true,
        adjustment_access_message: null,
      })

      // Adjustment-only operator CANNOT recheck, mark unpaid, or approve original SEP top-up
      const adjElig = await sessionFetch(`/admin/wallet-top-ups/${topUpA.id}/original-resolution`, toggleAdmin.cookie)
      expect(adjElig.status).toBe(200)
      expect(await adjElig.json()).toMatchObject({
        can_resolve: false,
        has_resolution_permission: false,
        has_approve_permission: false,
      })
      expect(
        (
          await sessionFetch(`/admin/wallet-top-ups/${topUpA.id}/original-resolution`, toggleAdmin.cookie, {
            method: "POST",
            body: JSON.stringify({ action: "recheck" }),
          })
        ).status,
      ).toBe(403)
      expect(
        (
          await sessionFetch(`/admin/wallet-top-ups/${topUpA.id}/original-resolution`, toggleAdmin.cookie, {
            method: "POST",
            body: JSON.stringify({
              action: "approve",
              decision_id: randomUUID(),
              evidence_call_id: "call_x",
              reason: "Must fail",
            }),
          })
        ).status,
      ).toBe(403)

      // Adjustment-only operator opens & resolves review on topUpA:
      // 1) Insufficient balance debit (150,000 > 100,000) -> 409, no partial debit!
      const openA = await sessionFetch(`/admin/wallet-top-ups/${topUpA.id}/discrepancy-reviews`, toggleAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ discrepancy_key: "adj_debit_check", source: "bank_statement", summary: "Overcredit" }),
      })
      expect(openA.status).toBe(200)
      const reviewA = (await openA.json()).review

      const debitTooHigh = await sessionFetch(
        `/admin/wallet-top-ups/${topUpA.id}/discrepancy-reviews/${reviewA.id}/resolve`,
        toggleAdmin.cookie,
        {
          method: "POST",
          body: JSON.stringify({
            decision_type: "debit",
            amount: 150_000,
            reason: "Exceeds balance",
            evidence_reference: "RBAC-DEB-150",
          }),
        },
      )
      expect(debitTooHigh.status).toBe(409)
      expect(
        Number((await storeCredit.retrieveAccountStats({ account_id: topUpA.store_credit_account_id! })).balance),
      ).toBe(100_000)
      const insufficientRevA = await topUps.retrieveWalletTopUpDiscrepancyReview(reviewA.id)
      expect(insufficientRevA.status).toBe("insufficient_balance")
      expect(insufficientRevA.decision_type).toBe("debit")
      expect(MathBN.convert(insufficientRevA.approved_amount ?? 0).toNumber()).toBe(150_000)
      expect(insufficientRevA.decision_id).toMatch(/^wtuadj_/)
      expect(insufficientRevA.operator_id).toBe(toggleAdmin.id)
      expect(insufficientRevA.store_credit_transaction_id).toBeNull()
      expect(insufficientRevA.resolved_at).toBeNull()
      const insufficientTxsA = await storeCredit.listAccountTransactions({
        account_id: topUpA.store_credit_account_id!,
      })
      expect(insufficientTxsA).toHaveLength(1)
      expect(insufficientTxsA.filter((tx) => tx.reference === WALLET_TOP_UP_ADJUSTMENT_REFERENCE)).toHaveLength(0)
      expect((await topUps.retrieveWalletTopUp(topUpA.id)).store_credit_transaction_id).toBe(originalCreditA)

      // Close insufficient-balance review without adjustment, then open a new review for valid 40,000 debit + replay.
      const closeInsufficient = await sessionFetch(
        `/admin/wallet-top-ups/${topUpA.id}/discrepancy-reviews/${reviewA.id}/resolve`,
        toggleAdmin.cookie,
        {
          method: "POST",
          body: JSON.stringify({
            decision_type: "no_adjustment",
            reason: "Re-evaluated exact debit amount",
            evidence_reference: "RBAC-NONE-1",
          }),
        },
      )
      expect(closeInsufficient.status).toBe(200)
      expect((await closeInsufficient.json()).review.status).toBe("resolved_no_adjustment")

      const openA2 = await sessionFetch(`/admin/wallet-top-ups/${topUpA.id}/discrepancy-reviews`, toggleAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ discrepancy_key: "adj_debit_valid", source: "bank_statement", summary: "Partial reversal" }),
      })
      expect(openA2.status).toBe(200)
      const reviewA2 = (await openA2.json()).review

      // 2) Valid debit (40,000) + replay -> exactly 1 audited adjustment transaction, original credit preserved!
      const debitPayload = {
        decision_type: "debit",
        amount: 40_000,
        reason: "Confirmed partial reversal",
        evidence_reference: "RBAC-DEB-40",
      }
      const debitOk = await sessionFetch(
        `/admin/wallet-top-ups/${topUpA.id}/discrepancy-reviews/${reviewA2.id}/resolve`,
        toggleAdmin.cookie,
        { method: "POST", body: JSON.stringify(debitPayload) },
      )
      expect(debitOk.status).toBe(200)
      const debitOkBody = await debitOk.json()
      expect(debitOkBody.replayed).toBe(false)
      expect(debitOkBody.review).toMatchObject({
        id: reviewA2.id,
        status: "resolved_adjusted",
        decision_type: "debit",
        operator_id: toggleAdmin.id,
      })
      expect(MathBN.convert(debitOkBody.review.approved_amount).toNumber()).toBe(40_000)
      expect(debitOkBody.review.decision_id).toMatch(/^wtuadj_/)
      expect(debitOkBody.review.store_credit_transaction_id).toMatch(/^sc_trx_/)

      const debitReplay = await sessionFetch(
        `/admin/wallet-top-ups/${topUpA.id}/discrepancy-reviews/${reviewA2.id}/resolve`,
        toggleAdmin.cookie,
        { method: "POST", body: JSON.stringify(debitPayload) },
      )
      expect(debitReplay.status).toBe(200)
      const debitReplayBody = await debitReplay.json()
      expect(debitReplayBody.replayed).toBe(true)
      expect(debitReplayBody.review.id).toBe(debitOkBody.review.id)
      expect(debitReplayBody.review.decision_id).toBe(debitOkBody.review.decision_id)
      expect(debitReplayBody.review.store_credit_transaction_id).toBe(
        debitOkBody.review.store_credit_transaction_id,
      )
      expect(debitReplayBody.review.operator_id).toBe(toggleAdmin.id)

      expect(
        Number((await storeCredit.retrieveAccountStats({ account_id: topUpA.store_credit_account_id! })).balance),
      ).toBe(60_000)
      const txsA = await storeCredit.listAccountTransactions({ account_id: topUpA.store_credit_account_id! })
      expect(txsA).toHaveLength(2)
      const adjustmentTxsA = txsA.filter((tx) => tx.reference === WALLET_TOP_UP_ADJUSTMENT_REFERENCE)
      expect(adjustmentTxsA).toHaveLength(1)
      expect(adjustmentTxsA[0].id).toBe(debitOkBody.review.store_credit_transaction_id)
      expect(adjustmentTxsA[0].reference_id).toBe(debitOkBody.review.decision_id)
      expect(adjustmentTxsA[0].type).toBe("debit")
      expect(Number(adjustmentTxsA[0].amount)).toBe(40_000)
      expect(txsA.filter((tx) => tx.reference === "wallet_top_up")).toHaveLength(1)
      expect((await topUps.retrieveWalletTopUp(topUpA.id)).store_credit_transaction_id).toBe(originalCreditA)

      // Super Admin resolves reviewB with credit (+25,000 IRR) without explicit wallet adjustment policy assignment
      const saList = await sessionFetch(`/admin/wallet-top-ups?q=${topUpB.id}`, superAdmin.cookie)
      expect(saList.status).toBe(200)
      expect(await saList.json()).toMatchObject({ can_adjust: true, adjustment_access_message: null })

      const saCreditPayload = {
        decision_type: "credit",
        amount: 25_000,
        reason: "Super Admin wildcard credit adjustment",
        evidence_reference: "SA-CR-25",
      }
      const saResolveB = await sessionFetch(
        `/admin/wallet-top-ups/${topUpB.id}/discrepancy-reviews/${reviewB.id}/resolve`,
        superAdmin.cookie,
        {
          method: "POST",
          body: JSON.stringify(saCreditPayload),
        },
      )
      expect(saResolveB.status).toBe(200)
      const saResolveBody = await saResolveB.json()
      expect(saResolveBody.replayed).toBe(false)
      expect(saResolveBody.review).toMatchObject({
        status: "resolved_adjusted",
        operator_id: superAdmin.id,
      })
      expect(saResolveBody.review.decision_id).toMatch(/^wtuadj_/)
      expect(saResolveBody.review.store_credit_transaction_id).toMatch(/^sc_trx_/)

      const saReplayB = await sessionFetch(
        `/admin/wallet-top-ups/${topUpB.id}/discrepancy-reviews/${reviewB.id}/resolve`,
        superAdmin.cookie,
        {
          method: "POST",
          body: JSON.stringify(saCreditPayload),
        },
      )
      expect(saReplayB.status).toBe(200)
      const saReplayBody = await saReplayB.json()
      expect(saReplayBody.replayed).toBe(true)
      expect(saReplayBody.review.decision_id).toBe(saResolveBody.review.decision_id)
      expect(saReplayBody.review.store_credit_transaction_id).toBe(saResolveBody.review.store_credit_transaction_id)

      expect(
        Number((await storeCredit.retrieveAccountStats({ account_id: topUpB.store_credit_account_id! })).balance),
      ).toBe(125_000)
      const txsB = await storeCredit.listAccountTransactions({ account_id: topUpB.store_credit_account_id! })
      const adjustmentTxsB = txsB.filter((tx) => tx.reference === WALLET_TOP_UP_ADJUSTMENT_REFERENCE)
      expect(adjustmentTxsB).toHaveLength(1)
      expect(adjustmentTxsB[0].id).toBe(saResolveBody.review.store_credit_transaction_id)
      expect((await topUps.retrieveWalletTopUp(topUpB.id)).store_credit_transaction_id).toBe(originalCreditB)

      // Revoke policy from toggleRole while toggleAdmin remains signed in -> NEXT request immediately denies!
      const revokeRes = await sessionFetch(
        `/admin/rbac/roles/${toggleRole.id}/policies/${adjustmentPolicyId}`,
        superAdmin.cookie,
        { method: "DELETE" },
      )
      expect(revokeRes.status).toBe(200)

      const revokedList = await sessionFetch(`/admin/wallet-top-ups?q=${topUpB.id}`, toggleAdmin.cookie)
      expect(revokedList.status).toBe(200)
      expect(await revokedList.json()).toMatchObject({
        can_adjust: false,
        adjustment_access_message: WALLET_ADJUSTMENT_PERMISSION_MESSAGE,
      })

      const revokedOpen = await sessionFetch(`/admin/wallet-top-ups/${topUpB.id}/discrepancy-reviews`, toggleAdmin.cookie, {
        method: "POST",
        body: JSON.stringify({ discrepancy_key: "after_revoke", source: "admin_manual_review" }),
      })
      expect(revokedOpen.status).toBe(403)
      expect(await revokedOpen.json()).toEqual({ message: WALLET_ADJUSTMENT_PERMISSION_MESSAGE })

      const revokedResolve = await sessionFetch(
        `/admin/wallet-top-ups/${topUpB.id}/discrepancy-reviews/${reviewB.id}/resolve`,
        toggleAdmin.cookie,
        {
          method: "POST",
          body: JSON.stringify({
            decision_type: "no_adjustment",
            reason: "Must fail after revoke",
            evidence_reference: "REVOKED-1",
          }),
        },
      )
      expect(revokedResolve.status).toBe(403)
      expect(await revokedResolve.json()).toEqual({ message: WALLET_ADJUSTMENT_PERMISSION_MESSAGE })
    } finally {
      if (oldEnvAdjOps === undefined) delete process.env.WALLET_ADJUSTMENT_OPERATOR_IDS
      else process.env.WALLET_ADJUSTMENT_OPERATOR_IDS = oldEnvAdjOps
      if (oldEnvSepOps === undefined) delete process.env.SEP_EVIDENCE_OPERATOR_IDS
      else process.env.SEP_EVIDENCE_OPERATOR_IDS = oldEnvSepOps
    }
  })

  it("enforces Store top-up history auth, empty list, recent-50 deterministic ordering, isolation, safe projection, and fixture cancellation (TOPUP-21/23)", async () => {
    const topUps = topUpService()
    const storeCredit = storeCreditService()
    const pg = app.container.resolve<{ raw(sql: string, bindings?: unknown[]): Promise<unknown> }>(
      ContainerRegistrationKeys.PG_CONNECTION,
    )

    // 1. Unauthenticated request returns 401.
    const unauth = await fetch(`${app.baseUrl}/store/wallet/top-ups`, {
      headers: { "x-publishable-api-key": publishableKey },
    })
    expect(unauth.status).toBe(401)

    // 2. Empty customer list returns 200 { top_ups: [], count: 0, limit: 20, offset: 0 } with Cache-Control: no-store (never 403/404).
    const emptyCustomer = await createCustomer()
    const emptyRes = await storeFetch("/store/wallet/top-ups", emptyCustomer.token)
    expect(emptyRes.status).toBe(200)
    expect(emptyRes.headers.get("cache-control")).toBe("no-store")
    expect(await emptyRes.json()).toEqual({ top_ups: [], count: 0, limit: 20, offset: 0 })

    // Invalid pagination query parameters return HTTP 400.
    for (const badQuery of ["?limit=0", "?limit=101", "?offset=-1", "?limit=abc", "?offset=1.5"]) {
      const badRes = await storeFetch(`/store/wallet/top-ups${badQuery}`, emptyCustomer.token)
      expect(badRes.status).toBe(400)
    }

    // Detail endpoint preserves 404 for missing ID and 403 for another customer's attempt.
    const missingDetail = await storeFetch("/store/wallet/top-up/wtu_nonexistent_999", emptyCustomer.token)
    expect(missingDetail.status).toBe(404)

    // 3. Paginated top-up history (default limit=20, offset=0), deterministic (created_at DESC, id DESC) ordering across page boundaries, isolation, and safe projection.
    const owner = await createCustomer()
    const other = await createCustomer()

    const otherRow = await topUps.createWalletTopUps({
      customer_id: other.id,
      amount: 99_000,
      currency_code: "irr",
      gateway: "sep",
      status: "succeeded",
      payment_reference: `wtu_other_${randomUUID()}`,
      gateway_link: "https://secret-gateway.example/other",
      verification_metadata: { secret: "other-secret" },
      gateway_evidence: [{ secret: "other-evidence" }],
      original_resolution: { actor_id: "usr_internal", reason: "internal review note" },
    })

    const forbiddenDetail = await storeFetch(`/store/wallet/top-up/${otherRow.id}`, owner.token)
    expect(forbiddenDetail.status).toBe(403)

    const statuses = ["pending", "processing", "succeeded", "failed", "cancelled"] as const
    const createdRows: Array<{ id: string; createdAt: Date }> = []
    const histRun = randomUUID().replace(/-/g, "").slice(0, 8)
    const baseMs = Date.UTC(2026, 11, 16, 10, 0, 0)
    const tiedTopDate = new Date(Date.UTC(2026, 11, 16, 12, 0, 0))
    const tiedBoundaryDate = new Date(baseMs + 44 * 1_000)

    for (let i = 0; i < 55; i++) {
      const row = await topUps.createWalletTopUps({
        customer_id: owner.id,
        amount: 10_000 + i * 1_000,
        currency_code: "irr",
        gateway: "sep",
        status: statuses[i % statuses.length],
        payment_reference: `wtu_hist_${histRun}_${i}`,
        gateway_transaction_id: `sepfx_hist_${histRun}_${i}`,
        bank_tracking_code: i % 2 === 0 ? `TRK-${i}` : null,
        failure_reason: statuses[i % statuses.length] === "cancelled" ? "payment_cancelled" : null,
        gateway_link: `https://api.jibimo.com/v2/ipg/redirect/secret_${i}`,
        verification_metadata: { raw_provider_payload: { secret: i } },
        gateway_evidence: [{ raw: `evidence_${i}` }],
        original_resolution: { review_note: `internal_${i}` },
        reconciliation_state: { internal_slot: i },
        issuance_claim_token: `claim_secret_${i}`,
        idempotency_key: `idem_secret_${i}`,
      })
      // Create tied timestamps both at the top (i >= 52) and straddling the offset=10 page boundary (i in [43..46]).
      const createdAt =
        i >= 52
          ? tiedTopDate
          : i >= 43 && i <= 46
            ? tiedBoundaryDate
            : new Date(baseMs + i * 1_000)
      await pg.raw('UPDATE "wallet_top_up" SET "created_at" = ? WHERE "id" = ?', [createdAt.toISOString(), row.id])
      createdRows.push({ id: row.id, createdAt })
    }

    const expectedOrderedIds = [...createdRows]
      .sort((a, b) => {
        const timeDiff = b.createdAt.getTime() - a.createdAt.getTime()
        if (timeDiff !== 0) return timeDiff
        return b.id.localeCompare(a.id)
      })
      .map((entry) => entry.id)

    // Default page without query parameters -> limit=20, offset=0, count=55.
    const historyRes1 = await storeFetch("/store/wallet/top-ups", owner.token)
    expect(historyRes1.status).toBe(200)
    expect(historyRes1.headers.get("cache-control")).toBe("no-store")
    const historyBody1 = (await historyRes1.json()) as {
      top_ups: Array<Record<string, unknown>>
      count: number
      limit: number
      offset: number
    }
    expect(historyBody1.count).toBe(55)
    expect(historyBody1.limit).toBe(20)
    expect(historyBody1.offset).toBe(0)
    expect(historyBody1.top_ups).toHaveLength(20)
    expect(historyBody1.top_ups.map((row) => row.id)).toEqual(expectedOrderedIds.slice(0, 20))
    // Verify the 3 top tied-timestamp rows are strictly ordered by id DESC.
    const tiedIdsReturned = historyBody1.top_ups.slice(0, 3).map((row) => String(row.id))
    expect(tiedIdsReturned).toEqual([...tiedIdsReturned].sort((a, b) => b.localeCompare(a)))
    // Customer isolation: never includes other customer's attempt.
    expect(historyBody1.top_ups.some((row) => row.id === otherRow.id || row.customer_id === other.id)).toBe(false)
    // One row per attempt (no duplicate IDs).
    expect(new Set(historyBody1.top_ups.map((row) => row.id)).size).toBe(20)
    // Exact allowlisted Store projection keys; no payable URLs, raw provider payloads, internal review data, or secrets.
    const expectedAllowedKeys = [
      "amount",
      "bank_tracking_code",
      "created_at",
      "currency_code",
      "customer_id",
      "failure_reason",
      "gateway",
      "gateway_transaction_id",
      "id",
      "payment_reference",
      "processed_at",
      "status",
      "store_credit_account_id",
      "store_credit_transaction_id",
      "updated_at",
    ]
    for (const row of historyBody1.top_ups) {
      expect(Object.keys(row).sort()).toEqual(expectedAllowedKeys)
      assertSafeStoreProjection(row)
      expect(row).not.toHaveProperty("original_resolution")
      expect(row).not.toHaveProperty("reconciliation_state")
      expect(row).not.toHaveProperty("idempotency_key")
    }

    // Supplying only `limit` defaults `offset` to 0; equal timestamps straddling offset=10 preserve id DESC order across pages.
    const onlyLimitPage1 = (await (await storeFetch("/store/wallet/top-ups?limit=10", owner.token)).json()) as {
      top_ups: Array<{ id: string }>
      count: number
      limit: number
      offset: number
    }
    expect(onlyLimitPage1).toMatchObject({ count: 55, limit: 10, offset: 0 })
    expect(onlyLimitPage1.top_ups.map((r) => r.id)).toEqual(expectedOrderedIds.slice(0, 10))

    const topUpPage2 = (await (await storeFetch("/store/wallet/top-ups?limit=10&offset=10", owner.token)).json()) as {
      top_ups: Array<{ id: string }>
      count: number
      limit: number
      offset: number
    }
    expect(topUpPage2).toMatchObject({ count: 55, limit: 10, offset: 10 })
    expect(topUpPage2.top_ups.map((r) => r.id)).toEqual(expectedOrderedIds.slice(10, 20))
    const boundaryTopUpIds = [...onlyLimitPage1.top_ups.slice(8, 10), ...topUpPage2.top_ups.slice(0, 2)].map((r) => r.id)
    expect(boundaryTopUpIds).toEqual(expectedOrderedIds.slice(8, 12))
    expect(boundaryTopUpIds).toEqual([...boundaryTopUpIds].sort((a, b) => b.localeCompare(a)))

    // Supplying only `offset` defaults `limit` to 20.
    const onlyOffsetRes = (await (await storeFetch("/store/wallet/top-ups?offset=25", owner.token)).json()) as {
      top_ups: Array<{ id: string }>
      count: number
      limit: number
      offset: number
    }
    expect(onlyOffsetRes).toMatchObject({ count: 55, limit: 20, offset: 25 })
    expect(onlyOffsetRes.top_ups.map((r) => r.id)).toEqual(expectedOrderedIds.slice(25, 45))

    // Partial final page returns remaining 5 items with full total count.
    const finalTopUpPage = (await (await storeFetch("/store/wallet/top-ups?limit=10&offset=50", owner.token)).json()) as {
      top_ups: Array<{ id: string }>
      count: number
      limit: number
      offset: number
    }
    expect(finalTopUpPage).toMatchObject({ count: 55, limit: 10, offset: 50 })
    expect(finalTopUpPage.top_ups.map((r) => r.id)).toEqual(expectedOrderedIds.slice(50, 55))

    // Re-reading history is deterministic and has zero payment/ledger side effects.
    const historyRes2 = await storeFetch("/store/wallet/top-ups", owner.token)
    expect(historyRes2.status).toBe(200)
    expect(((await historyRes2.json()) as { top_ups: Array<{ id: string }> }).top_ups.map((r) => r.id)).toEqual(
      expectedOrderedIds.slice(0, 20),
    )
    expect(await storeCredit.listStoreCreditAccounts({ customer_id: owner.id, currency_code: "irr" })).toHaveLength(0)

    // 3b. Financial transactions deterministic ordering (created_at DESC, id DESC) across page boundaries & customer isolation.
    const txCustomer = await createCustomer()
    const txOther = await createCustomer()
    const txWallet = await storeCredit.createStoreCreditAccounts({ customer_id: txCustomer.id, currency_code: "irr" })
    const txOtherWallet = await storeCredit.createStoreCreditAccounts({ customer_id: txOther.id, currency_code: "irr" })
    await storeCredit.creditAccounts([
      { account_id: txOtherWallet.id, amount: 90_000, reference: "wallet_top_up", reference_id: `other_${randomUUID()}` },
    ])

    const seededTxEntries: Array<{ id: string; createdAt: Date }> = []
    const txTiedDate = new Date(Date.UTC(2026, 11, 16, 11, 0, 0))
    for (let i = 0; i < 12; i++) {
      const refSuffix = `${histRun}_${i}`
      const isDebit = i % 4 === 1 || i % 4 === 3
      const created = isDebit
        ? await storeCredit.debitAccounts([
            {
              account_id: txWallet.id,
              amount: 5_000,
              reference: i % 4 === 1 ? "cart" : "wallet_top_up_adjustment",
              reference_id: i % 4 === 1 ? `cart_${refSuffix}` : `adj_${refSuffix}`,
            },
          ])
        : await storeCredit.creditAccounts([
            {
              account_id: txWallet.id,
              amount: 50_000,
              reference: i % 4 === 0 ? "wallet_top_up" : "order_cancellation",
              reference_id: i % 4 === 0 ? `wtu_${refSuffix}` : `order_cancellation_refund:ord_${refSuffix}`,
            },
          ])
      const txRow = created[0]
      const createdAt = i <= 3 ? txTiedDate : new Date(baseMs + i * 1_000)
      await pg.raw('UPDATE "store_credit_account_transaction" SET "created_at" = ? WHERE "id" = ?', [
        createdAt.toISOString(),
        txRow.id,
      ])
      seededTxEntries.push({ id: txRow.id, createdAt })
    }

    const expectedTxIds = [...seededTxEntries]
      .sort((a, b) => {
        const timeDiff = b.createdAt.getTime() - a.createdAt.getTime()
        if (timeDiff !== 0) return timeDiff
        return b.id.localeCompare(a.id)
      })
      .map((entry) => entry.id)

    const txPage1 = (await (await storeFetch("/store/customers/me/wallet/transactions?limit=10&offset=0", txCustomer.token)).json()) as {
      transactions: Array<{ id: string }>
      count: number
      limit: number
      offset: number
    }
    expect(txPage1).toMatchObject({ count: 12, limit: 10, offset: 0 })
    expect(txPage1.transactions.map((t) => t.id)).toEqual(expectedTxIds.slice(0, 10))

    const txPage2 = (await (await storeFetch("/store/customers/me/wallet/transactions?limit=10&offset=10", txCustomer.token)).json()) as {
      transactions: Array<{ id: string }>
      count: number
      limit: number
      offset: number
    }
    expect(txPage2).toMatchObject({ count: 12, limit: 10, offset: 10 })
    expect(txPage2.transactions.map((t) => t.id)).toEqual(expectedTxIds.slice(10, 12))
    const boundaryTxIds = [...txPage1.transactions.slice(8, 10), ...txPage2.transactions.slice(0, 2)].map((t) => t.id)
    expect(boundaryTxIds).toEqual(expectedTxIds.slice(8, 12))
    expect(boundaryTxIds).toEqual([...boundaryTxIds].sort((a, b) => b.localeCompare(a)))

    // 4. Synthetic fixture gateway cancellation (status=0/state=-3) persists one cancelled attempt, zero ledger entries, unchanged balance.
    const cancelCustomer = await createCustomer()
    const cancelInitRes = await storeFetch("/store/wallet/top-up/initiate", cancelCustomer.token, {
      method: "POST",
      body: JSON.stringify({ amount: AMOUNT, method: "sep", idempotency_key: `cancel_http_${randomUUID()}` }),
    })
    expect(cancelInitRes.status).toBe(200)
    const cancelInit = await cancelInitRes.json()
    const cancelTrx = cancelInit.payment.trx as string

    const cancelPost = await fetch(`${app.baseUrl}/payment/wallet/sep/fixture/${cancelTrx}?action=cancel`, {
      method: "POST",
      redirect: "manual",
    })
    expect(cancelPost.status).toBe(303)
    const cancelCb = await fetch(`${app.baseUrl}${cancelPost.headers.get("location")}`, { redirect: "manual" })
    expect(cancelCb.status).toBe(302)

    let cancelledRow = await topUps.retrieveWalletTopUp(cancelInit.top_up.id)
    for (let poll = 0; poll < 60 && cancelledRow.status !== "cancelled"; poll++) {
      await wait(25)
      cancelledRow = await topUps.retrieveWalletTopUp(cancelInit.top_up.id)
    }
    if (cancelledRow.status !== "cancelled") {
      await reconcileFixtureWalletSep(app.container, cancelInit.top_up.id, new Date())
      cancelledRow = await topUps.retrieveWalletTopUp(cancelInit.top_up.id)
    }
    expect(cancelledRow).toMatchObject({
      id: cancelInit.top_up.id,
      status: "cancelled",
      failure_reason: "payment_cancelled",
      active_unresolved: false,
      store_credit_transaction_id: null,
    })

    const cancelHistory = await (await storeFetch("/store/wallet/top-ups", cancelCustomer.token)).json()
    expect(cancelHistory.top_ups).toHaveLength(1)
    expect(cancelHistory.top_ups[0]).toMatchObject({
      id: cancelInit.top_up.id,
      amount: AMOUNT,
      currency_code: "irr",
      status: "cancelled",
      store_credit_transaction_id: null,
    })
    const cancelWallet = await (await storeFetch("/store/customers/me/wallet", cancelCustomer.token)).json()
    expect(cancelWallet.wallet.balance).toBe(0)
    const cancelTxRes = await (await storeFetch("/store/customers/me/wallet/transactions", cancelCustomer.token)).json()
    expect(cancelTxRes.transactions).toHaveLength(0)
    expect(await storeCredit.listStoreCreditAccounts({ customer_id: cancelCustomer.id, currency_code: "irr" })).toHaveLength(0)
  })

  browserTest("verifies cancelled and successful SEP top-up history, reload persistence, customer isolation, statuses, and independent empty/error states in Chrome (TOPUP-22/23)", async () => {
    const topUps = topUpService()
    const storeCredit = storeCreditService()
    const customerA = await createCustomer()
    const customerB = await createCustomer()

    // Seed Customer B with pending, processing, failed, and unknown-status attempts (zero ledger credits).
    const customerBPending = await topUps.createWalletTopUps({
      customer_id: customerB.id,
      amount: 30_000,
      currency_code: "irr",
      gateway: "sep",
      status: "pending",
      payment_reference: `wtu_b_pend_${randomUUID().slice(0, 8)}`,
      bank_tracking_code: null,
    })
    const customerBProcessing = await topUps.createWalletTopUps({
      customer_id: customerB.id,
      amount: 40_000,
      currency_code: "irr",
      gateway: "sep",
      status: "processing",
      payment_reference: `wtu_b_proc_${randomUUID().slice(0, 8)}`,
      bank_tracking_code: null,
    })
    const customerBFailed = await topUps.createWalletTopUps({
      customer_id: customerB.id,
      amount: 50_000,
      currency_code: "irr",
      gateway: "sep",
      status: "failed",
      payment_reference: `wtu_b_fail_${randomUUID().slice(0, 8)}`,
      failure_reason: "payment_expired_unpaid",
      bank_tracking_code: null,
    })
    const customerBUnknown = await topUps.createWalletTopUps({
      customer_id: customerB.id,
      amount: 60_000,
      currency_code: "irr",
      gateway: "sep",
      status: "unexpected_gateway_status",
      payment_reference: `wtu_b_unk_${randomUUID().slice(0, 8)}`,
      bank_tracking_code: null,
    })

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
        if (storefront.exitCode !== null || attempt > 60) throw new Error("Fixture Storefront did not start")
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
        // --- Part 1: Customer A cancelled top-up -> return -> reload -> successful top-up -> return -> reload ---
        const contextA = await browser.newContext()
        const pageA = await contextA.newPage()
        await contextA.addCookies([{ name: "_medusa_jwt", value: customerA.token, url: origin }])
        await pageA.goto(`${origin}/account/wallet`, { waitUntil: "domcontentloaded" })

        expect(await pageA.locator("html").getAttribute("dir")).toBe("rtl")
        await pageA.getByTestId("wallet-top-up-history-empty").waitFor({ timeout: 20_000 })
        await pageA.getByTestId("wallet-transactions-empty").waitFor({ timeout: 20_000 })

        const fillAndSubmitToman = async (toman: string, expectedFormatted: string) => {
          const amountInput = pageA.getByLabel("مبلغ شارژ (تومان)")
          const submitButton = pageA.locator('form button[type="submit"]')
          await amountInput.waitFor({ timeout: 20_000 })
          await pageA.getByText(/محدوده مجاز شارژ با درگاه سپ:/).waitFor({ timeout: 20_000 })
          for (let attempt = 0; attempt < 10; attempt++) {
            await amountInput.fill(toman)
            if ((await amountInput.inputValue()) === expectedFormatted) break
            await wait(250)
          }
          await pageA.waitForFunction(
            () => {
              const btn = document.querySelector('form button[type="submit"]') as HTMLButtonElement | null
              return Boolean(btn && !btn.disabled)
            },
            undefined,
            { timeout: 20_000 },
          )
          await submitButton.click()
          await pageA.waitForURL(/\/payment\/wallet\/sep\/fixture\/sepfx_/, {
            timeout: 20_000,
            waitUntil: "domcontentloaded",
          })
        }

        // 1a. Cancelled SEP top-up (15,000 Toman = 150,000 Rial)
        const pageAErrors: string[] = []
        pageA.on("pageerror", (err: Error) => pageAErrors.push(`pageerror:${err.message}`))
        pageA.on("requestfailed", (req: { url(): string; failure(): { errorText?: string } | null }) => {
          pageAErrors.push(`reqfail:${req.url()}:${req.failure()?.errorText ?? ""}`)
        })
        await fillAndSubmitToman("15000", "15,000")
        await pageA.getByRole("button", { name: /Cancel wallet top-up/i }).click()
        try {
          await pageA.waitForURL(/\/payment-result\?type=wallet_top_up&top_up_id=wtu_/, {
            timeout: 20_000,
            waitUntil: "domcontentloaded",
          })
        } catch (err) {
          throw new Error(`Cancel redirect failed at url=${pageA.url()} errors=${JSON.stringify(pageAErrors)}: ${String(err)}`)
        }
        const cancelledTopUpId = new URL(pageA.url()).searchParams.get("top_up_id")!
        // Wait for async subscriber or ensure reconciliation ran
        for (let poll = 0; poll < 40; poll++) {
          if ((await topUps.retrieveWalletTopUp(cancelledTopUpId)).status === "cancelled") break
          await wait(50)
        }
        if ((await topUps.retrieveWalletTopUp(cancelledTopUpId)).status !== "cancelled") {
          await reconcileFixtureWalletSep(app.container, cancelledTopUpId, new Date())
        }
        await pageA.getByText("شارژ کیف پول لغو شد").waitFor({ timeout: 20_000 })

        // Return to /account/wallet via SPA link (verifying React Query invalidation on cancellation!)
        await pageA.getByRole("link", { name: "بازگشت به کیف پول" }).click()
        await pageA.waitForURL(/\/account\/wallet/, { timeout: 20_000, waitUntil: "domcontentloaded" })
        await pageA.getByTestId("wallet-top-up-history-list").waitFor({ timeout: 20_000 })

        const assertCancelledState = async () => {
          const items = pageA.getByTestId("wallet-top-up-history-item")
          expect(await items.count()).toBe(1)
          expect(await items.first().getAttribute("data-top-up-id")).toBe(cancelledTopUpId)
          expect(await items.first().getAttribute("data-top-up-status")).toBe("cancelled")
          expect(await items.first().getByTestId("wallet-top-up-status").innerText()).toBe("لغوشده")
          expect(await items.first().getByTestId("wallet-top-up-amount").innerText()).toMatch(/15,000 تومان|۱۵٬۰۰۰ تومان/)
          expect(await items.first().locator("time").count()).toBe(1)
          await pageA.getByTestId("wallet-transactions-empty").waitFor({ timeout: 10_000 })
          expect(await storeCredit.listStoreCreditAccounts({ customer_id: customerA.id, currency_code: "irr" })).toHaveLength(0)
        }
        await assertCancelledState()

        // Reload and verify cancelled row count, zero ledger entries, and unchanged balance persist.
        await pageA.reload({ waitUntil: "domcontentloaded" })
        await pageA.getByTestId("wallet-top-up-history-list").waitFor({ timeout: 20_000 })
        await assertCancelledState()

        // 1b. Successful SEP top-up (20,000 Toman = 200,000 Rial)
        await fillAndSubmitToman("20000", "20,000")
        await pageA.getByRole("button", { name: /Pay wallet top-up/i }).click()
        await pageA.waitForURL(/\/payment-result\?type=wallet_top_up&top_up_id=wtu_/, {
          timeout: 20_000,
          waitUntil: "domcontentloaded",
        })
        const succeededTopUpId = new URL(pageA.url()).searchParams.get("top_up_id")!
        for (let poll = 0; poll < 40; poll++) {
          if ((await topUps.retrieveWalletTopUp(succeededTopUpId)).status === "succeeded") break
          await wait(50)
        }
        if ((await topUps.retrieveWalletTopUp(succeededTopUpId)).status !== "succeeded") {
          await reconcileFixtureWalletSep(app.container, succeededTopUpId, new Date())
        }
        await pageA.getByText("شارژ کیف پول موفق بود").waitFor({ timeout: 20_000 })

        await pageA.getByRole("link", { name: "مشاهده کیف پول" }).click()
        await pageA.waitForURL(/\/account\/wallet/, { timeout: 20_000, waitUntil: "domcontentloaded" })
        await pageA.getByTestId("wallet-content").waitFor({ timeout: 20_000 })
        await pageA.getByTestId("wallet-transactions-list").waitFor({ timeout: 20_000 })

        const assertSucceededPlusCancelledState = async () => {
          expect(await pageA.getByTestId("wallet-content").innerText()).toMatch(/20,000 تومان|۲۰٬۰۰۰ تومان/)
          const historyItems = pageA.getByTestId("wallet-top-up-history-item")
          await pageA.waitForFunction(
            () => document.querySelectorAll('[data-testid="wallet-top-up-history-item"]').length === 2,
            undefined,
            { timeout: 15_000 },
          )
          expect(await historyItems.count()).toBe(2)
          expect(await historyItems.nth(0).getAttribute("data-top-up-id")).toBe(succeededTopUpId)
          expect(await historyItems.nth(0).getAttribute("data-top-up-status")).toBe("succeeded")
          expect(await historyItems.nth(0).getByTestId("wallet-top-up-status").innerText()).toBe("موفق")
          expect(await historyItems.nth(0).getByTestId("wallet-top-up-amount").innerText()).toMatch(/20,000 تومان|۲۰٬۰۰۰ تومان/)

          expect(await historyItems.nth(1).getAttribute("data-top-up-id")).toBe(cancelledTopUpId)
          expect(await historyItems.nth(1).getAttribute("data-top-up-status")).toBe("cancelled")
          expect(await historyItems.nth(1).getByTestId("wallet-top-up-status").innerText()).toBe("لغوشده")

          const txArticles = pageA.getByTestId("wallet-transactions-list").locator("article")
          expect(await txArticles.count()).toBe(1)

          const accounts = await storeCredit.listStoreCreditAccounts({ customer_id: customerA.id, currency_code: "irr" })
          expect(accounts).toHaveLength(1)
          const ledgerTxs = await storeCredit.listAccountTransactions({ account_id: accounts[0].id })
          expect(ledgerTxs).toHaveLength(1)
          expect(ledgerTxs[0].reference).toBe("wallet_top_up")
          expect(ledgerTxs[0].reference_id).toBe(succeededTopUpId)
          expect(Number((await storeCredit.retrieveAccountStats({ account_id: accounts[0].id })).balance)).toBe(200_000)
        }
        await assertSucceededPlusCancelledState()

        // Reload and verify history row counts and ledger credit count stay identical.
        await pageA.reload({ waitUntil: "domcontentloaded" })
        await pageA.getByTestId("wallet-content").waitFor({ timeout: 20_000 })
        await pageA.getByTestId("wallet-transactions-list").waitFor({ timeout: 20_000 })
        await assertSucceededPlusCancelledState()
        await contextA.close()

        // --- Part 2: Customer B isolation, pending/processing/failed/unknown statuses, omitted optional fields, independent empty ledger ---
        const contextB = await browser.newContext()
        const pageB = await contextB.newPage()
        await contextB.addCookies([{ name: "_medusa_jwt", value: customerB.token, url: origin }])
        await pageB.goto(`${origin}/account/wallet`, { waitUntil: "domcontentloaded" })
        await pageB.getByTestId("wallet-top-up-history-list").waitFor({ timeout: 20_000 })
        await pageB.getByTestId("wallet-transactions-empty").waitFor({ timeout: 20_000 })

        const bHistorySection = pageB.getByTestId("wallet-top-up-history-section")
        const bItems = bHistorySection.getByTestId("wallet-top-up-history-item")
        expect(await bItems.count()).toBe(4)

        const bIds = await bItems.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-top-up-id")))
        expect(bIds).not.toContain(cancelledTopUpId)
        expect(bIds).not.toContain(succeededTopUpId)
        expect(new Set(bIds)).toEqual(
          new Set([customerBPending.id, customerBProcessing.id, customerBFailed.id, customerBUnknown.id]),
        )

        const statusById = async (id: string) => {
          const item = bHistorySection.locator(`[data-top-up-id="${id}"]`)
          return {
            attr: await item.getAttribute("data-top-up-status"),
            label: await item.getByTestId("wallet-top-up-status").innerText(),
            text: await item.innerText(),
          }
        }
        expect(await statusById(customerBPending.id)).toMatchObject({ attr: "pending", label: "در انتظار پرداخت" })
        expect(await statusById(customerBProcessing.id)).toMatchObject({ attr: "processing", label: "در حال پردازش" })
        expect(await statusById(customerBFailed.id)).toMatchObject({ attr: "failed", label: "ناموفق" })
        const unknownState = await statusById(customerBUnknown.id)
        expect(unknownState.attr).toBe("unknown")
        expect(unknownState.label).toBe("وضعیت نامشخص")
        expect(unknownState.label).not.toContain("موفق")

        // Absent optional bank_tracking_code and internal failure_reason must not render.
        const bHistoryText = await bHistorySection.innerText()
        expect(bHistoryText).not.toContain("کد پیگیری بانکی")
        expect(bHistoryText).not.toContain("payment_expired_unpaid")
        await contextB.close()

        // --- Part 3: Independent history error state while balance & financial transactions continue working ---
        const contextErr = await browser.newContext()
        const pageErr = await contextErr.newPage()
        await contextErr.addCookies([{ name: "_medusa_jwt", value: customerA.token, url: origin }])
        const origListTopUps = topUps.listAndCountWalletTopUps.bind(topUps)
        let failedHistoryCalls = 0
        const listSpy = jest
          .spyOn(topUps, "listAndCountWalletTopUps")
          .mockImplementation((filters, config) => {
            const isHistoryListCall =
              Boolean(filters) &&
              typeof filters === "object" &&
              !("store_credit_transaction_id" in filters)
            if (isHistoryListCall && failedHistoryCalls < 2) {
              failedHistoryCalls++
              return Promise.reject(new Error(`Simulated history outage ${failedHistoryCalls}`))
            }
            return origListTopUps(filters, config)
          })

        try {
          await pageErr.goto(`${origin}/account/wallet`, { waitUntil: "domcontentloaded" })
          await pageErr.getByTestId("wallet-top-up-history-error").waitFor({ timeout: 20_000 })
          expect(await pageErr.getByTestId("wallet-top-up-history-error").innerText()).toContain(
            "دریافت سوابق شارژ کیف پول ناموفق بود.",
          )
          // Balance and financial transaction list remain intact independently of history failure!
          await pageErr.getByTestId("wallet-content").waitFor({ timeout: 10_000 })
          expect(await pageErr.getByTestId("wallet-content").innerText()).toMatch(/20,000 تومان|۲۰٬۰۰۰ تومان/)
          await pageErr.getByTestId("wallet-transactions-list").waitFor({ timeout: 10_000 })
          expect(await pageErr.getByTestId("wallet-transactions-list").locator("article").count()).toBe(1)

          // Retry recovers history cleanly without side effects.
          await pageErr.getByTestId("wallet-top-up-history-error").getByRole("button", { name: "تلاش دوباره" }).click()
          await pageErr.getByTestId("wallet-top-up-history-list").waitFor({ timeout: 20_000 })
          expect(await pageErr.getByTestId("wallet-top-up-history-item").count()).toBe(2)
        } finally {
          listSpy.mockRestore()
          await contextErr.close()
        }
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

  browserTest("verifies independent 10-row pagination, section order, removed intro copy, equal-timestamp ordering, and transaction types in Chrome (TOPUP-25/26)", async () => {
    const topUps = topUpService()
    const storeCredit = storeCreditService()
    const pg = app.container.resolve<{ raw(sql: string, bindings?: unknown[]): Promise<unknown> }>(
      ContainerRegistrationKeys.PG_CONNECTION,
    )
    const customer = await createCustomer()
    const wallet = await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
    const runTag = randomUUID().replace(/-/g, "").slice(0, 8)
    const baseMs = Date.UTC(2026, 11, 16, 14, 0, 0)
    const tiedTxDate = new Date(baseMs)
    const tiedTopUpDate = new Date(baseMs)

    // Seed 12 financial transactions (wallet_top_up, wallet_payment, order_cancellation_refund, manual_debit).
    // Indices 0..3 share tiedTxDate so they straddle the 10-row page boundary (rows 9, 10 on page 1; rows 11, 12 on page 2).
    const txSeeds: Array<{ id: string; createdAt: Date; type: string }> = []
    for (let i = 0; i < 12; i++) {
      const mod = i % 4
      const created =
        mod === 1 || mod === 3
          ? await storeCredit.debitAccounts([
              {
                account_id: wallet.id,
                amount: 10_000,
                reference: mod === 1 ? "cart" : "wallet_top_up_adjustment",
                reference_id: mod === 1 ? `cart_pg_${runTag}_${i}` : `adj_pg_${runTag}_${i}`,
              },
            ])
          : await storeCredit.creditAccounts([
              {
                account_id: wallet.id,
                amount: 50_000,
                reference: mod === 0 ? "wallet_top_up" : "order_cancellation",
                reference_id: mod === 0 ? `wtu_pg_${runTag}_${i}` : `order_cancellation_refund:ord_pg_${runTag}_${i}`,
              },
            ])
      const txRow = created[0]
      const createdAt = i <= 3 ? tiedTxDate : new Date(baseMs + i * 1_000)
      await pg.raw('UPDATE "store_credit_account_transaction" SET "created_at" = ? WHERE "id" = ?', [
        createdAt.toISOString(),
        txRow.id,
      ])
      txSeeds.push({
        id: txRow.id,
        createdAt,
        type:
          mod === 0
            ? "wallet_top_up"
            : mod === 1
              ? "wallet_payment"
              : mod === 2
                ? "order_cancellation_refund"
                : "manual_debit",
      })
    }
    const expectedTxIds = [...txSeeds]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
      .map((item) => item.id)

    // Seed 13 top-up attempts (including cancelled with no ledger entry, and succeeded with 1 ledger credit).
    // Indices 1..4 share tiedTopUpDate so they straddle the 10-row page boundary; index 0 is oldest on page 2.
    const topUpStatuses = ["succeeded", "cancelled", "failed", "pending"] as const
    const topUpSeeds: Array<{ id: string; createdAt: Date }> = []
    for (let i = 0; i < 13; i++) {
      const status = i === 12 ? "succeeded" : topUpStatuses[i % topUpStatuses.length]
      const row = await topUps.createWalletTopUps({
        customer_id: customer.id,
        amount: 20_000 + i * 1_000,
        currency_code: "irr",
        gateway: "sep",
        status,
        payment_reference: `wtu_br_pg_${runTag}_${i}`,
        gateway_transaction_id: `sepfx_br_pg_${runTag}_${i}`,
        store_credit_account_id: i === 12 ? wallet.id : null,
        store_credit_transaction_id: i === 12 ? txSeeds[8].id : null,
        failure_reason: status === "cancelled" ? "payment_cancelled" : null,
      })
      const createdAt =
        i === 0
          ? new Date(baseMs - 10_000)
          : i >= 1 && i <= 4
            ? tiedTopUpDate
            : new Date(baseMs + i * 1_000)
      await pg.raw('UPDATE "wallet_top_up" SET "created_at" = ? WHERE "id" = ?', [createdAt.toISOString(), row.id])
      topUpSeeds.push({ id: row.id, createdAt })
    }
    const expectedTopUpIds = [...topUpSeeds]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
      .map((item) => item.id)

    const observedTopUpCalls: Array<{ skip?: number; take?: number }> = []
    const origListAndCount = topUps.listAndCountWalletTopUps.bind(topUps)
    const topUpListSpy = jest
      .spyOn(topUps, "listAndCountWalletTopUps")
      .mockImplementation((filters, config) => {
        const cfg = (config ?? {}) as { skip?: number; take?: number }
        observedTopUpCalls.push({ skip: cfg.skip, take: cfg.take })
        return origListAndCount(filters, config)
      })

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
        if (storefront.exitCode !== null || attempt > 60) throw new Error("Fixture Storefront did not start")
        try {
          await fetch(`${origin}/account/wallet`, { signal: AbortSignal.timeout(1500) })
          break
        } catch {
          await wait(250)
        }
      }

      const { chromium } = require(storefrontBrowser!)
      const browser = await chromium.launch({ channel: "chrome" })
      const context = await browser.newContext()
      const page = await context.newPage()
      try {
        await context.addCookies([{ name: "_medusa_jwt", value: customer.token, url: origin }])
        await page.goto(`${origin}/account/wallet`, { waitUntil: "domcontentloaded" })

        expect(await page.locator("html").getAttribute("dir")).toBe("rtl")
        await page.getByTestId("wallet-transactions-list").waitFor({ timeout: 20_000 })
        await page.getByTestId("wallet-top-up-history-list").waitFor({ timeout: 20_000 })

        // Verify section order: «تراکنش‌های کیف پول» first, «سوابق شارژ کیف پول» second.
        const orderInfo = await page.evaluate(() => {
          const txSection = document.querySelector('[data-testid="wallet-transactions-section"]')
          const histSection = document.querySelector('[data-testid="wallet-top-up-history-section"]')
          if (!txSection || !histSection) return null
          return {
            txFollowsHist: Boolean(txSection.compareDocumentPosition(histSection) & Node.DOCUMENT_POSITION_FOLLOWING),
            txHeading: txSection.querySelector("h2")?.textContent?.trim(),
            histHeading: histSection.querySelector("h2")?.textContent?.trim(),
            txText: txSection.textContent ?? "",
            histText: histSection.textContent ?? "",
          }
        })
        expect(orderInfo).not.toBeNull()
        expect(orderInfo!.txFollowsHist).toBe(true)
        expect(orderInfo!.txHeading).toBe("تراکنش‌های کیف پول")
        expect(orderInfo!.histHeading).toBe("سوابق شارژ کیف پول")
        expect(orderInfo!.txText).not.toContain("سوابق شارژ، پرداخت، بازگشت وجه و تغییرات اعتبار کیف پول شما.")
        expect(orderInfo!.histText).not.toContain("درخواست‌های اخیر شارژ کیف پول شما")

        const txItems = () => page.getByTestId("wallet-transaction-item")
        const topUpItems = () => page.getByTestId("wallet-top-up-history-item")
        const txPagination = page.getByTestId("wallet-transactions-pagination")
        const topUpPagination = page.getByTestId("wallet-top-up-history-pagination")

        // Verify shared pagination controls and initial page 1 (10 rows per list).
        await txPagination.waitFor({ timeout: 10_000 })
        await topUpPagination.waitFor({ timeout: 10_000 })
        expect(await txPagination.getAttribute("class")).toBe(await topUpPagination.getAttribute("class"))

        const readTxState = async () => ({
          ids: await txItems().evaluateAll((els) => els.map((el) => el.getAttribute("data-transaction-id"))),
          types: await txItems().evaluateAll((els) => els.map((el) => el.getAttribute("data-transaction-type"))),
          pageText: await txPagination.innerText(),
          prevDisabled: await txPagination.getByRole("button", { name: "قبلی" }).isDisabled(),
          nextDisabled: await txPagination.getByRole("button", { name: "بعدی" }).isDisabled(),
        })
        const readTopUpState = async () => ({
          ids: await topUpItems().evaluateAll((els) => els.map((el) => el.getAttribute("data-top-up-id"))),
          pageText: await topUpPagination.innerText(),
          prevDisabled: await topUpPagination.getByRole("button", { name: "قبلی" }).isDisabled(),
          nextDisabled: await topUpPagination.getByRole("button", { name: "بعدی" }).isDisabled(),
        })

        expect(await readTxState()).toMatchObject({
          ids: expectedTxIds.slice(0, 10),
          prevDisabled: true,
          nextDisabled: false,
        })
        expect(await readTopUpState()).toMatchObject({
          ids: expectedTopUpIds.slice(0, 10),
          prevDisabled: true,
          nextDisabled: false,
        })
        expect((await txPagination.innerText())).toMatch(/صفحه [1۱]/)
        expect((await topUpPagination.innerText())).toMatch(/صفحه [1۱]/)

        // 1. Navigate transactions to Page 2 (partial final page: 2 rows); top-ups stays on Page 1.
        await txPagination.getByRole("button", { name: "بعدی" }).click()
        await page.waitForFunction(
          () => document.querySelectorAll('[data-testid="wallet-transaction-item"]').length === 2,
          undefined,
          { timeout: 15_000 },
        )
        const txPage2State = await readTxState()
        expect(txPage2State).toMatchObject({
          ids: expectedTxIds.slice(10, 12),
          prevDisabled: false,
          nextDisabled: true,
        })
        expect(txPage2State.pageText).toMatch(/صفحه [2۲]/)
        expect(await readTopUpState()).toMatchObject({
          ids: expectedTopUpIds.slice(0, 10),
          prevDisabled: true,
          nextDisabled: false,
        })

        // Verify all 4 transaction types across page 1 + page 2.
        const page1TxTypes = txSeeds
          .filter((s) => expectedTxIds.slice(0, 10).includes(s.id))
          .map((s) => s.type)
        expect(new Set([...page1TxTypes, ...txPage2State.types])).toEqual(
          new Set(["wallet_top_up", "wallet_payment", "order_cancellation_refund", "manual_debit"]),
        )

        // 2. Navigate top-up history to Page 2 (partial final page: 3 rows); transactions stays on Page 2.
        await topUpPagination.getByRole("button", { name: "بعدی" }).click()
        await page.waitForFunction(
          () => document.querySelectorAll('[data-testid="wallet-top-up-history-item"]').length === 3,
          undefined,
          { timeout: 15_000 },
        )
        const topUpPage2State = await readTopUpState()
        expect(topUpPage2State).toMatchObject({
          ids: expectedTopUpIds.slice(10, 13),
          prevDisabled: false,
          nextDisabled: true,
        })
        expect(topUpPage2State.pageText).toMatch(/صفحه [2۲]/)
        expect(await readTxState()).toMatchObject({
          ids: expectedTxIds.slice(10, 12),
          prevDisabled: false,
          nextDisabled: true,
        })

        // 3. Navigate transactions back to Page 1; top-ups stays on Page 2.
        await txPagination.getByRole("button", { name: "قبلی" }).click()
        await page.waitForFunction(
          () => document.querySelectorAll('[data-testid="wallet-transaction-item"]').length === 10,
          undefined,
          { timeout: 15_000 },
        )
        expect(await readTxState()).toMatchObject({
          ids: expectedTxIds.slice(0, 10),
          prevDisabled: true,
          nextDisabled: false,
        })
        expect(await readTopUpState()).toMatchObject({
          ids: expectedTopUpIds.slice(10, 13),
          prevDisabled: false,
          nextDisabled: true,
        })

        // 4. Navigate top-up history back to Page 1; transactions stays on Page 1.
        await topUpPagination.getByRole("button", { name: "قبلی" }).click()
        await page.waitForFunction(
          () => document.querySelectorAll('[data-testid="wallet-top-up-history-item"]').length === 10,
          undefined,
          { timeout: 15_000 },
        )
        expect(await readTopUpState()).toMatchObject({
          ids: expectedTopUpIds.slice(0, 10),
          prevDisabled: true,
          nextDisabled: false,
        })
        expect(await readTxState()).toMatchObject({
          ids: expectedTxIds.slice(0, 10),
          prevDisabled: true,
          nextDisabled: false,
        })

        // Verify Storefront requested limit=10 with independent offsets.
        expect(observedTopUpCalls).toEqual(
          expect.arrayContaining([
            { skip: 0, take: 10 },
            { skip: 10, take: 10 },
          ]),
        )
      } finally {
        topUpListSpy.mockRestore()
        await context.close()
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

  it("maps trace_number through live wallet Inquiry/Verify, preserves leading zeros and prior codes, and rejects mismatched evidence (TOPUP-28)", async () => {
    const admissions = admissionService()
    const topUps = topUpService()
    const storeCredit = storeCreditService()
    const liveConfig = {
      apiKey: "topup28-test-key",
      terminal: "123456",
      returnUrl: "https://shop.example/api/commerce/payment/wallet/sep/callback",
    }

    const createLiveTopUp = async (customerId: string, opts?: { terminal?: string }) => {
      const suffix = randomUUID().replace(/-/g, "").slice(0, 12)
      const trx = `trx_t28_${suffix}`
      const link = `https://api.jibimo.com/v2/ipg/redirect/${trx}`
      const issuedAt = new Date(Date.now() - 30_000)
      const timing = sepIssuanceTiming(issuedAt)
      const callbackAt = new Date(issuedAt.getTime() + 5_000)
      const paymentReference = `wtu_t28_${suffix}`
      const created = await topUps.createWalletTopUps({
        ...timing,
        customer_id: customerId,
        amount: AMOUNT,
        currency_code: "irr",
        gateway: "sep",
        status: "pending",
        issuance_state: "issued",
        active_unresolved: true,
        payment_reference: paymentReference,
        gateway_transaction_id: trx,
        gateway_link: link,
        gateway_expected_terminal: opts?.terminal ?? liveConfig.terminal,
        callback_received_at: callbackAt,
        next_check_at: callbackAt,
      })
      const topUp = Array.isArray(created) ? created[0] : created
      await admissions.claimSepTransaction({
        namespace: "live",
        gateway_transaction_id: trx,
        purpose: "wallet_top_up",
        attempt_id: topUp.id,
        payable_link: link,
      })
      return { topUp, trx, paymentReference }
    }

    const customer = await createCustomer()

    // 1. Inquiry 99 -> Verify 100 with trace_number="00123456", distinct tracking_id & rrn
    const case100 = await createLiveTopUp(customer.id)
    const rrn100 = "776655443322"
    const seq100: string[] = []
    const transport100 = jest.fn(async (url: string) => {
      seq100.push(url)
      if (url.endsWith(`/v2/ipg/trx/${case100.trx}`)) {
        return Response.json({
          tracking_id: case100.trx,
          rrn: rrn100,
          status: 0,
          state_code: 99,
          amount: AMOUNT,
          terminal_code: liveConfig.terminal,
        })
      }
      return Response.json({
        tracking_id: case100.trx,
        rrn: rrn100,
        trace_number: "00123456",
        status: 1,
        state_code: 100,
        amount: AMOUNT,
        terminal_code: liveConfig.terminal,
      })
    })
    const adapter100 = createLiveWalletSepAdapter(jibimoClient(liveConfig, transport100))
    await reconcileWalletSepTopUp(app.container, case100.topUp.id, case100.topUp.next_check_at!, adapter100)
    expect(seq100).toEqual([
      `https://api.jibimo.com/v2/ipg/trx/${case100.trx}`,
      "https://api.jibimo.com/v2/ipg/verify",
    ])
    const settled100 = await topUps.retrieveWalletTopUp(case100.topUp.id)
    expect(settled100).toMatchObject({
      status: "succeeded",
      issuance_state: "credited",
      bank_tracking_code: "00123456",
      gateway_transaction_id: case100.trx,
      payment_reference: case100.paymentReference,
    })

    const detailRes = await storeFetch(`/store/wallet/top-up/${case100.topUp.id}`, customer.token)
    expect(detailRes.status).toBe(200)
    const detailJson = await detailRes.json()
    assertSafeStoreProjection(detailJson.top_up)
    expect(detailJson.top_up).toMatchObject({
      id: case100.topUp.id,
      status: "succeeded",
      bank_tracking_code: "00123456",
      payment_reference: case100.paymentReference,
      gateway_transaction_id: case100.trx,
    })
    expect(detailJson.top_up.bank_tracking_code).not.toBe(case100.paymentReference)
    expect(detailJson.top_up.bank_tracking_code).not.toBe(case100.trx)
    expect(detailJson.top_up.bank_tracking_code).not.toBe(rrn100)

    const listRes = await storeFetch("/store/wallet/top-ups", customer.token)
    expect(listRes.status).toBe(200)
    const listJson = await listRes.json()
    expect(listJson.top_ups.find((row: { id: string }) => row.id === case100.topUp.id)).toMatchObject({
      bank_tracking_code: "00123456",
    })

    // Credited-but-held top-up preserves confirmed code when later correlated Inquiry omits trace_number
    await topUps.updateWalletTopUps({
      id: case100.topUp.id,
      link_closed_at: null,
      active_unresolved: true,
      next_check_at: new Date(),
    })
    const omitFollowUpAdapter = createLiveWalletSepAdapter(jibimoClient(liveConfig, async () => Response.json({
      tracking_id: case100.trx,
      status: 1,
      state_code: 100,
      amount: AMOUNT,
      terminal_code: liveConfig.terminal,
    })))
    await reconcileWalletSepTopUp(app.container, case100.topUp.id, new Date(), omitFollowUpAdapter)
    expect(await topUps.retrieveWalletTopUp(case100.topUp.id)).toMatchObject({
      bank_tracking_code: "00123456",
      active_unresolved: false,
    })

    // 2. Direct Inquiry state 101 with trace_number="00654321"
    const case101 = await createLiveTopUp(customer.id)
    await reconcileWalletSepTopUp(
      app.container,
      case101.topUp.id,
      case101.topUp.next_check_at!,
      createLiveWalletSepAdapter(jibimoClient(liveConfig, async () => Response.json({
        tracking_id: case101.trx,
        rrn: "554433221100",
        trace_number: "00654321",
        status: 1,
        state_code: 101,
        amount: AMOUNT,
        terminal_code: liveConfig.terminal,
      }))),
    )
    expect(await topUps.retrieveWalletTopUp(case101.topUp.id)).toMatchObject({
      status: "succeeded",
      issuance_state: "credited",
      bank_tracking_code: "00654321",
    })

    // 3. Admin recovery approve: (a) fills when previously null, (b) preserves confirmed code when omitted
    const reviewFill = await createLiveTopUp(customer.id)
    const reviewCall = await topUps.startGatewayCall({
      top_up_id: reviewFill.topUp.id,
      operation: "inquire",
      requested_at: new Date(),
    })
    await topUps.finishGatewayCall(
      reviewCall.id,
      {
        trx: reviewFill.trx,
        amount: AMOUNT,
        status: 1,
        state: 100,
        terminal: liveConfig.terminal,
        bank_tracking_code: "00332211",
        outcome: "response",
        http_status: 200,
        source: "operator",
      },
      new Date(),
      { issuance_state: "review", status: "processing", next_check_at: null },
    )
    await resolveOriginalWalletSep(app.container, reviewFill.topUp.id, "adm_topup28", {
      action: "approve",
      decision_id: randomUUID(),
      evidence_call_id: reviewCall.id,
      reason: "Confirmed paid by inquiry",
    })
    expect(await topUps.retrieveWalletTopUp(reviewFill.topUp.id)).toMatchObject({
      status: "succeeded",
      issuance_state: "credited",
      bank_tracking_code: "00332211",
    })

    await topUps.updateWalletTopUps({
      id: case100.topUp.id,
      active_unresolved: true,
      link_closed_at: null,
      next_check_at: null,
    })
    const preserveCall = await topUps.startGatewayCall({
      top_up_id: case100.topUp.id,
      operation: "inquire",
      requested_at: new Date(),
    })
    await topUps.finishGatewayCall(
      preserveCall.id,
      {
        trx: case100.trx,
        amount: AMOUNT,
        status: 1,
        state: 100,
        terminal: liveConfig.terminal,
        bank_tracking_code: null,
        outcome: "response",
        http_status: 200,
        source: "operator",
      },
      new Date(),
      {},
    )
    await resolveOriginalWalletSep(app.container, case100.topUp.id, "adm_topup28", {
      action: "approve",
      decision_id: randomUUID(),
      evidence_call_id: preserveCall.id,
      reason: "Close credited hold preserving confirmed code",
    })
    expect(await topUps.retrieveWalletTopUp(case100.topUp.id)).toMatchObject({
      bank_tracking_code: "00123456",
      active_unresolved: false,
    })

    // 4. Mismatched evidence keeps bank_tracking_code null, routes to review, and creates 0 credits
    const [accountBeforeMismatch] = await storeCredit.listStoreCreditAccounts(
      { customer_id: customer.id, currency_code: "irr" },
      { take: 1 },
    )
    const txBeforeMismatch = await storeCredit.listAccountTransactions({ account_id: accountBeforeMismatch.id })
    expect(txBeforeMismatch).toHaveLength(3)

    for (const mismatchPayload of [
      { tracking_id: "other_trx", amount: AMOUNT, terminal_code: liveConfig.terminal },
      { tracking_id: "__SELF__", amount: AMOUNT + 1000, terminal_code: liveConfig.terminal },
      { tracking_id: "__SELF__", amount: AMOUNT, terminal_code: "999999" },
    ]) {
      const mismatchCustomer = await createCustomer()
      const mismatched = await createLiveTopUp(mismatchCustomer.id)
      const payload = {
        ...mismatchPayload,
        tracking_id: mismatchPayload.tracking_id === "__SELF__" ? mismatched.trx : mismatchPayload.tracking_id,
        trace_number: "00888888",
        status: 1,
        state_code: 100,
      }
      await reconcileWalletSepTopUp(
        app.container,
        mismatched.topUp.id,
        mismatched.topUp.next_check_at!,
        createLiveWalletSepAdapter(jibimoClient(liveConfig, async () => Response.json(payload))),
      )
      expect(await topUps.retrieveWalletTopUp(mismatched.topUp.id)).toMatchObject({
        issuance_state: "review",
        bank_tracking_code: null,
        store_credit_transaction_id: null,
      })
      expect(await storeCredit.listStoreCreditAccounts({ customer_id: mismatchCustomer.id, currency_code: "irr" })).toHaveLength(0)
    }
    expect(await storeCredit.listAccountTransactions({ account_id: accountBeforeMismatch.id })).toHaveLength(3)

    // 5. Missing trace_number on correlated 100 still credits once with bank_tracking_code=null
    const missingCode = await createLiveTopUp(customer.id)
    await reconcileWalletSepTopUp(
      app.container,
      missingCode.topUp.id,
      missingCode.topUp.next_check_at!,
      createLiveWalletSepAdapter(jibimoClient(liveConfig, async () => Response.json({
        tracking_id: missingCode.trx,
        status: 1,
        state_code: 100,
        amount: AMOUNT,
        terminal_code: liveConfig.terminal,
      }))),
    )
    expect(await topUps.retrieveWalletTopUp(missingCode.topUp.id)).toMatchObject({
      status: "succeeded",
      issuance_state: "credited",
      bank_tracking_code: null,
    })
    expect(await storeCredit.listAccountTransactions({ account_id: accountBeforeMismatch.id })).toHaveLength(4)
  })

  browserTest("displays leading-zero trace_number and legacy no-code success on wallet result before and after full reload without extra credit in Chrome (TOPUP-28)", async () => {
    const admissions = admissionService()
    const topUps = topUpService()
    const storeCredit = storeCreditService()
    const customer = await createCustomer()
    const liveConfig = {
      apiKey: "topup28-chrome-key",
      terminal: "123456",
      returnUrl: "https://shop.example/api/commerce/payment/wallet/sep/callback",
    }

    const settleLiveTopUp = async (traceNumber?: string) => {
      const suffix = randomUUID().replace(/-/g, "").slice(0, 10)
      const trx = `trx_t28_chr_${suffix}`
      const link = `https://api.jibimo.com/v2/ipg/redirect/${trx}`
      const issuedAt = new Date(Date.now() - 30_000)
      const timing = sepIssuanceTiming(issuedAt)
      const callbackAt = new Date(issuedAt.getTime() + 5_000)
      const paymentReference = `wtu_t28_chr_${suffix}`
      const created = await topUps.createWalletTopUps({
        ...timing,
        customer_id: customer.id,
        amount: AMOUNT,
        currency_code: "irr",
        gateway: "sep",
        status: "pending",
        issuance_state: "issued",
        active_unresolved: true,
        payment_reference: paymentReference,
        gateway_transaction_id: trx,
        gateway_link: link,
        gateway_expected_terminal: liveConfig.terminal,
        callback_received_at: callbackAt,
        next_check_at: callbackAt,
      })
      const topUp = Array.isArray(created) ? created[0] : created
      await admissions.claimSepTransaction({
        namespace: "live",
        gateway_transaction_id: trx,
        purpose: "wallet_top_up",
        attempt_id: topUp.id,
        payable_link: link,
      })
      const rrn = `88${randomUUID().replace(/\D/g, "").slice(0, 10).padEnd(10, "2")}`
      await reconcileWalletSepTopUp(
        app.container,
        topUp.id,
        callbackAt,
        createLiveWalletSepAdapter(jibimoClient(liveConfig, async (url: string) => Response.json({
          tracking_id: trx,
          rrn,
          ...(traceNumber !== undefined && !url.includes("/v2/ipg/trx/") ? { trace_number: traceNumber } : {}),
          status: url.includes("/v2/ipg/trx/") ? 0 : 1,
          state_code: url.includes("/v2/ipg/trx/") ? 99 : 100,
          amount: AMOUNT,
          terminal_code: liveConfig.terminal,
        }))),
      )
      return { topUp: await topUps.retrieveWalletTopUp(topUp.id), trx, paymentReference, rrn }
    }

    const withCode = await settleLiveTopUp("00123456")
    const legacyNoCode = await settleLiveTopUp(undefined)
    expect(withCode.topUp).toMatchObject({ status: "succeeded", bank_tracking_code: "00123456" })
    expect(legacyNoCode.topUp).toMatchObject({ status: "succeeded", bank_tracking_code: null })

    const [account] = await storeCredit.listStoreCreditAccounts(
      { customer_id: customer.id, currency_code: "irr" },
      { take: 1 },
    )
    const creditsBefore = await storeCredit.listAccountTransactions({ account_id: account.id })
    expect(creditsBefore).toHaveLength(2)
    expect(Number((await storeCredit.retrieveAccountStats({ account_id: account.id })).balance)).toBe(AMOUNT * 2)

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
        await context.addCookies([{ name: "_medusa_jwt", value: customer.token, url: origin }])

        const assertWithCode = async () => {
          await page.getByRole("heading", { name: "شارژ کیف پول موفق بود" }).waitFor({ timeout: 20_000 })
          await page.getByText("کد پیگیری بانکی", { exact: true }).waitFor()
          await page.getByText("00123456", { exact: true }).waitFor()
          await page.getByText(withCode.paymentReference, { exact: true }).waitFor()
          const mainText = await page.locator('main[dir="rtl"]').innerText()
          expect(mainText).toContain("00123456")
          expect(mainText).toContain(withCode.paymentReference)
          expect(mainText).not.toContain(withCode.trx)
          expect(mainText).not.toContain(withCode.rrn)
        }

        await page.goto(`${origin}/payment-result?type=wallet_top_up&top_up_id=${encodeURIComponent(withCode.topUp.id)}`, {
          waitUntil: "domcontentloaded",
        })
        await assertWithCode()
        await page.reload({ waitUntil: "domcontentloaded" })
        await assertWithCode()

        const assertLegacyNoCode = async () => {
          await page.getByRole("heading", { name: "شارژ کیف پول موفق بود" }).waitFor({ timeout: 20_000 })
          await page.getByText(legacyNoCode.paymentReference, { exact: true }).waitFor()
          expect(await page.getByText("کد پیگیری بانکی", { exact: true }).count()).toBe(0)
        }

        await page.goto(`${origin}/payment-result?type=wallet_top_up&top_up_id=${encodeURIComponent(legacyNoCode.topUp.id)}`, {
          waitUntil: "domcontentloaded",
        })
        await assertLegacyNoCode()
        await page.reload({ waitUntil: "domcontentloaded" })
        await assertLegacyNoCode()

        const [accountAfter] = await storeCredit.listStoreCreditAccounts(
          { customer_id: customer.id, currency_code: "irr" },
          { take: 1 },
        )
        const creditsAfter = await storeCredit.listAccountTransactions({ account_id: accountAfter.id })
        expect(creditsAfter).toHaveLength(2)
        expect(Number((await storeCredit.retrieveAccountStats({ account_id: accountAfter.id })).balance)).toBe(AMOUNT * 2)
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
  }, 120_000)
})
