import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN, MedusaError, Modules } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"

import { ORDER_CANCELLATION_MODULE } from "../../modules/order-cancellation"
import type OrderCancellationService from "../../modules/order-cancellation/service"
import { recoverSettlementCredit } from "../../modules/order-cancellation/settlement-credit"
import { classifySepCapture } from "../../modules/payment-sep/capture-state"
import { checkoutAdmissions } from "../cart/admission"

type Attempt = Awaited<ReturnType<ReturnType<typeof checkoutAdmissions>["retrieveCheckoutAdmission"]>>

// The caller holds the SEP attempt and order settlement locks.
export async function findSepCancellationSettlement(container: MedusaContainer, attempt: Attempt, orderId: string) {
  const admissions = checkoutAdmissions(container)
  const attempts = await admissions.listCheckoutAdmissions({ order_id: orderId, method: "sep", status: "applied" }, { take: 2 })
  if (attempts.length !== 1 || attempts[0].id !== attempt.id || attempt.wallet_credit_transaction_id) return null

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({
    entity: "order_cart", filters: { order_id: orderId }, fields: ["cart_id"], pagination: { take: 2 },
  })
  if (links.length !== 1 || links[0].cart_id !== attempt.cart_id) return null

  const cancellations = container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
  const audits = await cancellations.listOrderCancellations({
    order_id: orderId, status: ["pending", "failed", "completed"],
  }, { take: 2 })
  const [audit] = audits
  const amount = MathBN.convert(attempt.amount ?? 0).toNumber()
  const referenceId = `order_cancellation_refund:${orderId}`
  if (audits.length !== 1 || !audit.store_credit_account_id || audit.ledger_reference_id !== referenceId ||
    audit.customer_id !== attempt.customer_id || audit.currency_code !== "irr" || attempt.currency_code !== "irr" ||
    !Number.isSafeInteger(amount) || amount <= 0 || !MathBN.eq(audit.amount ?? 0, amount) ||
    !attempt.verified_at || !attempt.gateway_transaction_id || attempt.gateway_disputed_at ||
    !MathBN.eq(attempt.verified_amount ?? 0, amount) || !attempt.payment_session_id ||
    !attempt.payment_collection_id || !attempt.payment_id) return null

  const order = await container.resolve(Modules.ORDER).retrieveOrder(orderId, { relations: ["transactions", "credit_lines"] })
  if (order.status !== "canceled" || order.currency_code !== "irr" || order.customer_id !== attempt.customer_id ||
    order.credit_lines?.some((line) => MathBN.gt(line.amount, 0))) return null
  const collection = await container.resolve(Modules.PAYMENT).retrievePaymentCollection(attempt.payment_collection_id, {
    relations: ["payments", "payments.payment_session", "payments.captures", "payments.captures.payment", "payments.refunds"],
  })
  const capture = classifySepCapture(collection.payments ?? [], {
    collectionId: attempt.payment_collection_id, sessionId: attempt.payment_session_id, amount,
  })
  const accounting = order.transactions?.filter((entry) => entry.reference === "capture") ?? []
  if (capture.state !== "captured" || !capture.capture.id || capture.payment.id !== attempt.payment_id ||
    collection.payments?.[0]?.data?.sep_attempt_id !== attempt.id || collection.payments?.some((payment) => payment.refunds?.length) ||
    accounting.length !== 1 || accounting[0].reference_id !== capture.capture.id ||
    accounting[0].currency_code !== "irr" || !MathBN.eq(accounting[0].amount, amount)) return null

  const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
  const credit = await recoverSettlementCredit(storeCredit, {
    account_id: audit.store_credit_account_id, customer_id: attempt.customer_id, currency_code: "irr",
    amount, reference: "order_cancellation", reference_id: referenceId,
  }).catch((error: unknown) => {
    if (error instanceof MedusaError && [MedusaError.Types.CONFLICT, MedusaError.Types.NOT_FOUND].some((type) => type === error.type)) return null
    throw error
  })
  if (!credit || (audit.store_credit_transaction_id && audit.store_credit_transaction_id !== credit.id)) return null
  return {
    references: {
      cancellation_id: audit.id, gateway_transaction_id: attempt.gateway_transaction_id, payment_id: attempt.payment_id,
      capture_id: capture.capture.id, ledger_reference_id: referenceId, ledger_transaction_id: credit.id,
    },
    complete: async () => {
      if (audit.status === "completed") return
      await cancellations.updateOrderCancellations({
        id: audit.id, status: "completed", store_credit_transaction_id: credit.id, error_message: null,
      })
    },
  }
}
