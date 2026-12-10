import type { MedusaContainer } from "@medusajs/framework/types"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"
import { MathBN } from "@medusajs/framework/utils"

import { creditSettlementOnce, recoverSettlementCredit } from "../../modules/order-cancellation/settlement-credit"
import { WALLET_TOP_UP_MODULE } from "../../modules/wallet-top-up"
import type WalletTopUpService from "../../modules/wallet-top-up/service"
import { withCustomerWallet } from "../../modules/wallet-top-up/wallet-lock"
import { MockJibimoClient } from "../../modules/payment-jibimo/mock-client"
import type { JibimoPaymentStatus } from "../../modules/payment-jibimo/types"

const statuses = new Set(["success", "failed", "canceled", "expired", "pending"])

export async function completeMockWalletTopUp(
  container: MedusaContainer,
  input: { trx: string; reference?: string; mockStatus: string },
) {
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const [original, duplicate] = await topUps.listWalletTopUps({ gateway_transaction_id: input.trx }, { take: 2 })
  if (!original || duplicate || (input.reference && input.reference !== original.payment_reference)) return null

  return withCustomerWallet(container, original.customer_id, original.currency_code, async () => {
    const topUp = await topUps.retrieveWalletTopUp(original.id)
    const amount = MathBN.convert(topUp.amount).toNumber()
    if (topUp.customer_id !== original.customer_id || topUp.gateway !== "jibimo" ||
      topUp.currency_code !== "irr" || original.currency_code !== "irr" ||
      topUp.gateway_transaction_id !== input.trx || topUp.payment_reference !== original.payment_reference ||
      !MathBN.eq(topUp.amount, original.amount) || !Number.isSafeInteger(amount) || amount <= 0) return null

    const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
    const [existing] = await storeCredit.listStoreCreditAccounts({
      customer_id: topUp.customer_id, currency_code: topUp.currency_code,
    }, { take: 1 })
    const settlement = (accountId: string) => ({
      account_id: accountId, customer_id: topUp.customer_id, currency_code: topUp.currency_code,
      amount, reference: "wallet_top_up", reference_id: topUp.id,
    } as const)
    const pause = async () => {
      await topUps.updateWalletTopUps({ id: topUp.id, status: "processing", failure_reason: "wallet_credit_requires_review" })
      return { ...topUp, status: "processing" }
    }
    const finish = (accountId: string, creditId: string) => topUps.updateWalletTopUps({
      id: topUp.id, status: "succeeded", store_credit_account_id: accountId,
      store_credit_transaction_id: creditId, failure_reason: null, processed_at: new Date(),
    })

    try {
      if (topUp.store_credit_account_id && topUp.store_credit_account_id !== existing?.id) return await pause()
      const credit = existing ? await recoverSettlementCredit(storeCredit, settlement(existing.id)) : null
      if (credit && existing) {
        if (topUp.store_credit_transaction_id && topUp.store_credit_transaction_id !== credit.id) return await pause()
        return topUp.status === "succeeded" && topUp.store_credit_transaction_id === credit.id
          ? topUp : await finish(existing.id, credit.id)
      }
      if (topUp.store_credit_transaction_id || topUp.status === "succeeded" ||
        topUp.status === "processing") return await pause()
      if (["failed", "cancelled", "canceled"].includes(topUp.status)) return topUp
      if (!statuses.has(input.mockStatus)) return topUp

      const client = new MockJibimoClient({ backendPublicUrl: process.env.BACKEND_PUBLIC_URL ?? "http://localhost:9000" })
      const verification = await client.verifyPayment({
        trx: input.trx, amount, reference: topUp.payment_reference,
        currencyCode: topUp.currency_code, mockStatus: input.mockStatus as JibimoPaymentStatus,
      })
      if (verification.reference !== topUp.payment_reference || verification.amount !== amount ||
        verification.currencyCode !== topUp.currency_code || verification.trackingId !== input.trx) return await pause()
      if (!verification.success) {
        if (verification.status === "pending") return topUp
        return await topUps.updateWalletTopUps({
          id: topUp.id, status: verification.status === "canceled" ? "cancelled" : "failed",
          failure_reason: `payment_${verification.status}`,
        })
      }

      const account = existing ?? await storeCredit.createStoreCreditAccounts({
        customer_id: topUp.customer_id, currency_code: topUp.currency_code,
      })
      await topUps.updateWalletTopUps({
        id: topUp.id, status: "processing", store_credit_account_id: account.id,
        verification_metadata: { mock: true, trx: input.trx, amount, reference: topUp.payment_reference, currency_code: topUp.currency_code },
      })
      const posted = await creditSettlementOnce(storeCredit, settlement(account.id))
      return await finish(account.id, posted.id)
    } catch {
      return await pause()
    }
  })
}
