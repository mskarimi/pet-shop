import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN, Modules } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"
import { SEP_PROVIDER_ID } from "../../modules/payment-sep/capture-state"
import { creditSettlementOnce, recoverSettlementCredit } from "../wallet/settlement-credit"
import { withCustomerWallet } from "../wallet/wallet-lock"
import { checkoutAdmissions } from "./admission"

type Attempt = Awaited<ReturnType<ReturnType<typeof checkoutAdmissions>["retrieveCheckoutAdmission"]>>

// Called under the same attempt lock as order application.
export async function settleUnappliedSep(container: MedusaContainer, attempt: Attempt, orderId?: string) {
  if (!attempt.active || attempt.status !== "verified" || attempt.order_id || attempt.payment_id ||
    !attempt.payment_collection_id || !attempt.gateway_transaction_id || !attempt.verified_at ||
    attempt.gateway_disputed_at || attempt.currency_code !== "irr") return false
  const amount = MathBN.convert(attempt.verified_amount ?? 0).toNumber()
  if (!Number.isSafeInteger(amount) || amount <= 0 || !MathBN.eq(attempt.amount ?? 0, amount)) return false

  const payments = container.resolve(Modules.PAYMENT)
  const collection = await payments.retrievePaymentCollection(attempt.payment_collection_id, {
    relations: ["payments", "payments.payment_session"],
  })
  if (collection.payments?.some((payment) => payment.provider_id === SEP_PROVIDER_ID &&
    (payment.payment_session?.id === attempt.payment_session_id || payment.data?.sep_attempt_id === attempt.id))) return false
  if (orderId) {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: [order] } = await query.graph({
      entity: "order", filters: { id: orderId },
      fields: ["id", "customer_id", "currency_code", "summary.paid_total", "summary.pending_difference"],
    })
    if (!order || order.customer_id !== attempt.customer_id || order.currency_code !== "irr" ||
      !MathBN.gt(order.summary?.paid_total ?? 0, 0) || !MathBN.eq(order.summary?.pending_difference ?? 1, 0)) return false
  } else if (collection.payments?.length) return false

  const admissions = checkoutAdmissions(container)
  const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
  return withCustomerWallet(container, attempt.customer_id, attempt.currency_code, async () => {
    let accountId = attempt.wallet_account_id
    if (!accountId) {
      const [existing] = await storeCredit.listStoreCreditAccounts({
        customer_id: attempt.customer_id, currency_code: "irr",
      }, { take: 1 })
      const account = existing ?? await storeCredit.createStoreCreditAccounts({
        customer_id: attempt.customer_id, currency_code: "irr",
      })
      accountId = account.id
      // A recorded account selects wallet settlement even if the ledger call is interrupted.
      await admissions.updateCheckoutAdmissions({ id: attempt.id, wallet_account_id: accountId })
    }
    const settlement = {
      account_id: accountId, customer_id: attempt.customer_id, amount, currency_code: "irr",
      reference: "sep_unapplied_payment", reference_id: attempt.id,
    } as const
    const credit = attempt.wallet_account_id
      ? await recoverSettlementCredit(storeCredit, settlement)
      : await creditSettlementOnce(storeCredit, settlement)
    if (!credit) return false
    await admissions.updateCheckoutAdmissions({
      id: attempt.id, status: "released", active: false, next_check_at: null, wallet_credit_transaction_id: credit.id,
      ...(attempt.original_resolution ? {
        original_resolution: { ...attempt.original_resolution, wallet_credit_transaction_id: credit.id },
      } : {}),
    })
    return true
  })
}
