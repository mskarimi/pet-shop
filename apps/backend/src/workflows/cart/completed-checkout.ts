import type { MedusaContainer } from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"

import { PAYMENT_RESULT_MODULE } from "../../modules/payment-result"
import type PaymentResultService from "../../modules/payment-result/service"
import { checkoutAdmissions } from "./admission"

type CheckoutOutcome = {
  method: "sep" | "wallet" | "jibimo" | null
  status: "confirmed" | "pending" | "review"
  order_id: string | null
  result_id: string | null
}

export async function readCompletedCheckout(
  container: MedusaContainer,
  input: { cart_id: string; customer_id: string; order_id: string | null; currency_code: string },
): Promise<CheckoutOutcome> {
  const { cart_id, customer_id, order_id, currency_code } = input
  const incomplete: CheckoutOutcome = { method: null, status: "pending", order_id, result_id: null }
  const admissions = checkoutAdmissions(container)
  const attempts = await admissions.listCheckoutAdmissions({ cart_id, customer_id })
  const applied = attempts.filter((attempt) => order_id && attempt.order_id === order_id && attempt.status === "applied")
  if (applied.length > 1) return { ...incomplete, status: "review" }

  const [winner] = applied
  if (winner?.method === "sep") {
    return { method: "sep", status: "confirmed", order_id, result_id: winner.id }
  }
  if (winner?.method === "wallet") {
    const review: CheckoutOutcome = { ...incomplete, method: "wallet", status: "review" }
    if (!winner.wallet_account_id || !winner.amount || !MathBN.gt(winner.amount, 0) || winner.currency_code !== currency_code) return review
    const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
    const [accounts, entries] = await Promise.all([
      storeCredit.listStoreCreditAccounts({ id: winner.wallet_account_id, customer_id, currency_code }),
      storeCredit.listAccountTransactions({ account_id: winner.wallet_account_id }),
    ])
    const debits = entries.filter((entry) =>
      entry.account_id === winner.wallet_account_id && entry.reference === "cart" &&
      entry.reference_id === cart_id && entry.type === "debit",
    )
    const [debit] = debits
    if (accounts.length !== 1 || debits.length !== 1 ||
      (!MathBN.eq(debit.amount, winner.amount) && !MathBN.eq(MathBN.mult(debit.amount, -1), winner.amount))) return review
    return { ...incomplete, method: "wallet", status: "confirmed" }
  }
  if (order_id) {
    const service = container.resolve<PaymentResultService>(PAYMENT_RESULT_MODULE)
    const results = await service.listPaymentResults({ cart_id, order_id, provider: "jibimo", status: "success" }, { take: 2 })
    if (results.length === 1) return { ...incomplete, method: "jibimo", status: "confirmed", result_id: results[0].id }
    if (results.length > 1) return { ...incomplete, status: "review" }
  }

  const unresolved = attempts.find((attempt) => attempt.active)
  return unresolved ? {
    method: unresolved.method,
    status: unresolved.status === "review" ? "review" : "pending",
    order_id,
    result_id: unresolved.method === "sep" ? unresolved.id : null,
  } : incomplete
}
