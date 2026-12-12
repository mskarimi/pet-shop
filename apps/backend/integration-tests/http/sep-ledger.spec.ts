import { randomUUID } from "node:crypto"
import { startSepTestApp } from "../sep-app"
import { Modules } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"

import { creditSettlementOnce, recoverSettlementCredit } from "../../src/modules/order-cancellation/settlement-credit"
import { PAYMENT_RESULT_MODULE } from "../../src/modules/payment-result"
import type PaymentResultService from "../../src/modules/payment-result/service"
import { WALLET_TOP_UP_MODULE } from "../../src/modules/wallet-top-up"
import type WalletTopUpService from "../../src/modules/wallet-top-up/service"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { settleUnappliedSep } from "../../src/workflows/cart/settle-unapplied-sep"
import { withSepAttempt } from "../../src/workflows/cart/start-fixture-sep"

jest.setTimeout(120_000)

describe("SEP settlement ledger", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  beforeAll(async () => { app = await startSepTestApp() })
  afterAll(async () => { await app?.shutdown() })
  it.each(["order_cancellation", "sep_unapplied_payment", "wallet_top_up"] as const)(
    "enforces one %s credit in the installed loyalty ledger and recovers its ID after commit",
    async (reference) => {
      const { container } = app
      const suffix = randomUUID()
      const customer = await container.resolve(Modules.CUSTOMER).createCustomers({ email: `sep-ledger-${suffix}@example.test` })
      const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
      const wallet = await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
      const input = {
        customer_id: customer.id,
        account_id: wallet.id,
        currency_code: "irr",
        amount: 50_000,
        reference,
        reference_id: `${reference}:${suffix}`,
      }
      const ledgerInput = {
        account_id: input.account_id,
        amount: input.amount,
        reference: input.reference,
        reference_id: input.reference_id,
      }

      // Bypass the application's pre-read to prove deduplication at the write boundary.
      const results = await Promise.allSettled([
        storeCredit.creditAccounts([ledgerInput]),
        storeCredit.creditAccounts([ledgerInput]),
      ])
      expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"])

      // Neither racing caller stored the ledger ID in application state.
      // Start recovery with only the durable financial reference.
      const recovered = await recoverSettlementCredit(storeCredit, input)
      expect(recovered?.id).toMatch(/^sc_trx_/)
      const repeated = await Promise.all([
        creditSettlementOnce(storeCredit, input),
        creditSettlementOnce(storeCredit, input),
      ])
      expect(repeated.map(({ id }) => id)).toEqual([recovered?.id, recovered?.id])
      await expect(recoverSettlementCredit(storeCredit, { ...input, amount: 49_999 })).rejects.toThrow()

      const entries = await storeCredit.listAccountTransactions({ account_id: wallet.id })
      expect(entries).toHaveLength(1)
      expect(Number((await storeCredit.retrieveAccountStats({ account_id: wallet.id })).balance)).toBe(input.amount)
    },
  )

  async function firstWallet() {
    const { container } = app
    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({ email: `sep-wallet-${randomUUID()}@example.test` })
    const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
    const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
    const topUp = await topUps.createWalletTopUps({
      customer_id: customer.id, currency_code: "irr", amount: 25_000,
      gateway: "jibimo", status: "pending", payment_reference: randomUUID(),
      gateway_transaction_id: `mock_jibimo_trx_${randomUUID()}`,
    })
    const callback = () => fetch(app.baseUrl + "/payment/wallet/jibimo/callback?" + new URLSearchParams({
      trx: topUp.gateway_transaction_id!, reference: topUp.payment_reference, mock_status: "success",
    }), { redirect: "manual" })
    const accounts = () => storeCredit.listStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
    expect(await accounts()).toHaveLength(0)
    return { customer, topUp, topUps, storeCredit, callback, accounts }
  }

  it("recovers a mock top-up from the committed ledger when success persistence fails", async () => {
    const oldMode = process.env.PAYMENT_PROVIDER_MODE
    process.env.PAYMENT_PROVIDER_MODE = "mock"
    const fixture = await firstWallet()
    const update = fixture.topUps.updateWalletTopUps.bind(fixture.topUps)
    const updates = jest.spyOn(fixture.topUps, "updateWalletTopUps").mockImplementation(async (input, config) => {
      if (!Array.isArray(input) && "status" in input && input.status === "succeeded") {
        throw new Error("stop after ledger commit")
      }
      return update(input as Parameters<typeof update>[0], config)
    })
    try {
      const response = await fixture.callback()
      expect(response.status).toBe(302)
      const pendingRedirect = new URL(response.headers.get("location")!)
      expect(pendingRedirect.origin).toBe("http://127.0.0.1:8000")
      expect(pendingRedirect.pathname).toBe("/payment-result")
      expect(pendingRedirect.searchParams.get("type")).toBe("wallet_top_up")
      expect(pendingRedirect.searchParams.get("status")).toBe("pending")
      const processing = await fixture.topUps.retrieveWalletTopUp(fixture.topUp.id)
      expect(processing).toMatchObject({ status: "processing", store_credit_transaction_id: null })
      const [wallet] = await fixture.accounts()
      const [credit] = await fixture.storeCredit.listAccountTransactions({ account_id: wallet.id })
      expect(credit).toMatchObject({ reference: "wallet_top_up", reference_id: fixture.topUp.id, type: "credit" })
      updates.mockRestore()
      const replays = await Promise.all([fixture.callback(), fixture.callback()])
      for (const replay of replays) {
        expect(new URL(replay.headers.get("location")!).searchParams.get("status")).toBe("success")
      }
      expect(await fixture.topUps.retrieveWalletTopUp(fixture.topUp.id)).toMatchObject({
        status: "succeeded", store_credit_account_id: wallet.id, store_credit_transaction_id: credit.id,
      })
      expect(await fixture.storeCredit.listAccountTransactions({ account_id: wallet.id })).toHaveLength(1)
      expect(Number((await fixture.storeCredit.retrieveAccountStats({ account_id: wallet.id })).balance)).toBe(25_000)
    } finally {
      updates.mockRestore()
      process.env.PAYMENT_PROVIDER_MODE = oldMode
    }
  })

  it("serializes concurrent first-time mock top-up and unapplied SEP settlement on one wallet", async () => {
    const oldMode = process.env.PAYMENT_PROVIDER_MODE
    process.env.PAYMENT_PROVIDER_MODE = "mock"
    try {
      const fixture = await firstWallet()
      const { container } = app
      const admissions = checkoutAdmissions(container)
      const cart = await container.resolve(Modules.CART).createCarts({
        customer_id: fixture.customer.id, currency_code: "irr",
      })
      const collection = await container.resolve(Modules.PAYMENT).createPaymentCollections({ currency_code: "irr", amount: 50_000 })
      const attempt = await admissions.createCheckoutAdmissions({
        cart_id: cart.id, customer_id: fixture.customer.id, payment_collection_id: collection.id,
        method: "sep", status: "verified", currency_code: "irr", amount: 50_000,
        gateway_transaction_id: `ledger-${randomUUID()}`, verified_at: new Date(), verified_amount: 50_000,
      })
      const settle = () => withSepAttempt(container, attempt.id, async () =>
        settleUnappliedSep(container, await admissions.retrieveCheckoutAdmission(attempt.id)),
      )
      const update = admissions.updateCheckoutAdmissions.bind(admissions)
      const interruption = jest.spyOn(admissions, "updateCheckoutAdmissions").mockImplementation((async (input, context) => {
        if (!Array.isArray(input) && "wallet_credit_transaction_id" in input && input.wallet_credit_transaction_id) {
          throw new Error("Unapplied credit committed before settlement finalization")
        }
        return update(input, context)
      }) as typeof admissions.updateCheckoutAdmissions)
      let callbacks: Response[]
      try {
        const [settlement, ...responses] = await Promise.all([
          settle().then(() => null, (error: unknown) => error),
          fixture.callback(), fixture.callback(),
        ])
        expect(settlement).toEqual(new Error("Unapplied credit committed before settlement finalization"))
        callbacks = responses
      } finally {
        interruption.mockRestore()
      }
      const interrupted = await admissions.retrieveCheckoutAdmission(attempt.id)
      expect(interrupted).toMatchObject({ status: "verified", wallet_account_id: expect.any(String), wallet_credit_transaction_id: null })
      const committed = await fixture.storeCredit.listAccountTransactions({ account_id: interrupted.wallet_account_id! })
      expect(committed.filter((entry) => entry.reference === "sep_unapplied_payment")).toHaveLength(1)
      expect(await settle()).toBe(true)
      for (const response of callbacks) {
        expect(new URL(response.headers.get("location")!).searchParams.get("status")).toBe("success")
      }
      expect(await settle()).toBe(false)
      const accounts = await fixture.accounts()
      expect(accounts).toHaveLength(1)
      const [wallet] = accounts
      const entries = await fixture.storeCredit.listAccountTransactions({ account_id: wallet.id })
      expect(entries).toHaveLength(2)
      const topUp = entries.find((entry) => entry.reference === "wallet_top_up")
      const unapplied = entries.find((entry) => entry.reference === "sep_unapplied_payment")
      expect(topUp?.reference_id).toBe(fixture.topUp.id)
      expect(unapplied?.reference_id).toBe(attempt.id)
      expect(await fixture.topUps.retrieveWalletTopUp(fixture.topUp.id)).toMatchObject({
        status: "succeeded", store_credit_transaction_id: topUp?.id,
      })
      expect(await admissions.retrieveCheckoutAdmission(attempt.id)).toMatchObject({
        status: "released", active: false, wallet_account_id: wallet.id, wallet_credit_transaction_id: unapplied?.id,
      })
      expect(Number((await fixture.storeCredit.retrieveAccountStats({ account_id: wallet.id })).balance)).toBe(75_000)
    } finally {
      process.env.PAYMENT_PROVIDER_MODE = oldMode
    }
  })

  it("gates legacy mock checkout by PAYMENT_PROVIDER_MODE and redirects to STOREFRONT_PUBLIC_ORIGIN", async () => {
    const trx = `mock_jibimo_trx_${randomUUID().replace(/-/g, "").slice(0, 16)}`
    expect((await fetch(`${app.baseUrl}/payment/gateways/jibimo/mock?trx=${trx}`)).status).toBe(404)
    expect((await fetch(`${app.baseUrl}/payment/gateways/jibimo/callback?trx=${trx}&mock_status=failed`, { redirect: "manual" })).status).toBe(404)

    const payment = app.container.resolve(Modules.PAYMENT) as {
      listPaymentSessions: (filters?: unknown, config?: unknown) => Promise<unknown[]>
      retrievePaymentSession: (id: string) => Promise<unknown>
      updatePaymentSession: (input: unknown) => Promise<unknown>
    }
    const results = app.container.resolve<PaymentResultService>(PAYMENT_RESULT_MODULE)
    const fakeSession = {
      id: `payses_mock_${randomUUID().slice(0, 8)}`,
      provider_id: "pp_jibimo_jibimo",
      payment_collection_id: "pay_col_mock",
      amount: 35_000,
      currency_code: "irr",
      data: {
        trx,
        cart_id: "cart_mock",
        reference: "ref_mock",
      },
    }

    const oldMode = process.env.PAYMENT_PROVIDER_MODE
    const oldOrigin = process.env.STOREFRONT_PUBLIC_ORIGIN
    const oldLegacyResult = process.env.STOREFRONT_PAYMENT_RESULT_URL
    const listSpy = jest.spyOn(payment, "listPaymentSessions").mockResolvedValue([fakeSession] as never)
    const retrieveSpy = jest.spyOn(payment, "retrievePaymentSession").mockResolvedValue(fakeSession as never)
    const updateSpy = jest.spyOn(payment, "updatePaymentSession").mockResolvedValue(fakeSession as never)

    try {
      process.env.PAYMENT_PROVIDER_MODE = "mock"
      const mockPage = await fetch(`${app.baseUrl}/payment/gateways/jibimo/mock?trx=${trx}`)
      expect(mockPage.status).toBe(200)
      expect(await mockPage.text()).toContain(trx)

      const mockGatewayRedirect = await fetch(
        `${app.baseUrl}/payment/gateways/jibimo/mock?trx=${trx}&mock_status=failed`,
        { redirect: "manual" },
      )
      expect(mockGatewayRedirect.status).toBe(302)
      expect(mockGatewayRedirect.headers.get("location")).toBe(
        `${app.baseUrl}/payment/gateways/jibimo/callback?trx=${trx}&mock_status=failed`,
      )

      const callback = await fetch(mockGatewayRedirect.headers.get("location")!, { redirect: "manual" })
      expect(callback.status).toBe(302)
      const redirectUrl = new URL(callback.headers.get("location")!)
      expect(redirectUrl.origin).toBe("http://127.0.0.1:8000")
      expect(redirectUrl.pathname).toBe("/payment-result")
      const resultId = redirectUrl.searchParams.get("result_id")
      expect(resultId).toBeTruthy()
      const saved = await results.retrievePaymentResult(resultId!)
      expect(saved).toMatchObject({ trx, status: "failed", currency_code: "irr" })
      expect(Number(saved.amount)).toBe(35_000)

      // Preserves configured STOREFRONT_PAYMENT_RESULT_URL fallback when STOREFRONT_PUBLIC_ORIGIN is unset.
      delete process.env.STOREFRONT_PUBLIC_ORIGIN
      process.env.STOREFRONT_PAYMENT_RESULT_URL = "http://127.0.0.1:8000/checkout/payment-result"
      const legacyCallback = await fetch(
        `${app.baseUrl}/payment/gateways/jibimo/callback?trx=${trx}&mock_status=failed`,
        { redirect: "manual" },
      )
      expect(legacyCallback.status).toBe(302)
      const legacyUrl = new URL(legacyCallback.headers.get("location")!)
      expect(legacyUrl.origin).toBe("http://127.0.0.1:8000")
      expect(legacyUrl.pathname).toBe("/checkout/payment-result")
      expect(legacyUrl.searchParams.get("result_id")).toBe(resultId)
    } finally {
      listSpy.mockRestore()
      retrieveSpy.mockRestore()
      updateSpy.mockRestore()
      if (oldMode === undefined) delete process.env.PAYMENT_PROVIDER_MODE
      else process.env.PAYMENT_PROVIDER_MODE = oldMode
      if (oldOrigin === undefined) delete process.env.STOREFRONT_PUBLIC_ORIGIN
      else process.env.STOREFRONT_PUBLIC_ORIGIN = oldOrigin
      if (oldLegacyResult === undefined) delete process.env.STOREFRONT_PAYMENT_RESULT_URL
      else process.env.STOREFRONT_PAYMENT_RESULT_URL = oldLegacyResult
    }
  })
})
