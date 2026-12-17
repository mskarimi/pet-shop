import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { PAYMENT_RESULT_MODULE } from "../../../../../modules/payment-result"
import PaymentResultService from "../../../../../modules/payment-result/service"
import { readSepReconciliationState } from "../../../../../modules/payment-sep/reconciliation-policy"
import { isSepFollowUpTerminalUnpaid, readSepFollowUpState } from "../../../../../workflows/order/sep-follow-up-state"
import {
  PAYMENT_RESULT_EXPIRED_UNPAID_MESSAGE_FA,
  PAYMENT_RESULT_MESSAGES_FA,
  type PaymentResultStatus,
} from "../../../../../modules/payment-result/status"

import { checkoutAdmissions } from "../../../../../workflows/cart/admission"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const resultId = req.params.result_id
  res.setHeader("Cache-Control", "no-store")
  if (resultId.startsWith("ckad_")) {
    const customerId = req.auth_context?.actor_id
    const [attempt] = customerId
      ? await checkoutAdmissions(req.scope).listCheckoutAdmissions({
          id: resultId, customer_id: customerId, method: "sep",
        }, { take: 1 })
      : []
    if (!attempt) {
      res.status(404).json({ success: false, status: "unknown", message: PAYMENT_RESULT_MESSAGES_FA.unknown })
      return
    }
    const followUpControl = readSepFollowUpState(attempt.follow_up_control)
    const terminalUnpaid = isSepFollowUpTerminalUnpaid(followUpControl)
    const success = attempt.status === "applied" && Boolean(attempt.order_id) && !terminalUnpaid
    const recState = readSepReconciliationState(attempt.reconciliation_state)
    const evidenceState = typeof attempt.gateway_evidence?.state === "number" ? attempt.gateway_evidence.state : null
    const canceled = !success && !terminalUnpaid && attempt.status === "released" && !attempt.wallet_credit_transaction_id &&
      (recState.terminal_outcome === "canceled" || evidenceState === -3)
    const verifyExpired = !success && !terminalUnpaid && attempt.status === "released" && !attempt.wallet_credit_transaction_id &&
      (recState.terminal_outcome === "verify_expired" || evidenceState === -7)
    const status: PaymentResultStatus = terminalUnpaid
      ? "unpaid"
      : success
        ? "success"
        : attempt.wallet_credit_transaction_id
          ? "wallet_credited"
          : attempt.status === "review" || attempt.local_recovery_held
            ? "review"
            : canceled
              ? "canceled"
              : attempt.status === "released"
                ? "failed"
                : "pending"
    const expiredUnpaid = recState.terminal_outcome === "expired_unpaid" ||
      attempt.gateway_evidence?.expired_unpaid === true ||
      attempt.original_resolution?.expired_unpaid === true
    const message = status === "failed" && verifyExpired
      ? PAYMENT_RESULT_MESSAGES_FA.expired
      : status === "failed" && expiredUnpaid
        ? PAYMENT_RESULT_EXPIRED_UNPAID_MESSAGE_FA
        : PAYMENT_RESULT_MESSAGES_FA[status]
    res.json({
      success, status, message, tracking_id: attempt.store_tracking_code ?? attempt.id,
      bank_tracking_id: attempt.bank_tracking_code,
      payment_review_required: terminalUnpaid ? false : Boolean(attempt.gateway_disputed_at),
      ...(success ? { payment: {
        provider: "sep", amount: null, currency_code: null,
        reference_id: null, tracking_id: attempt.store_tracking_code ?? attempt.id, order_id: attempt.order_id, cart_id: attempt.cart_id,
      } } : {}),
    })
    return
  }
  const service = req.scope.resolve<PaymentResultService>(PAYMENT_RESULT_MODULE)
  const [result] = await service.listPaymentResults({ id: resultId }, { take: 1 })

  if (!result) {
    res.status(404).json({ success: false, status: "unknown", message: PAYMENT_RESULT_MESSAGES_FA.unknown })
    return
  }

  const status = (result.status || "unknown") as PaymentResultStatus
  let ownedCartId: string | null = null
  if (status === "success" && result.cart_id && req.auth_context?.actor_id) {
    const { data: [cart] } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "cart", fields: ["id", "customer_id"], filters: { id: result.cart_id },
    })
    if (cart?.customer_id === req.auth_context.actor_id) ownedCartId = cart.id
  }
  res.json({
    success: status === "success",
    status,
    message: PAYMENT_RESULT_MESSAGES_FA[status] ?? PAYMENT_RESULT_MESSAGES_FA.unknown,
    payment: {
      provider: result.provider,
      amount: result.amount,
      currency_code: result.currency_code,
      reference_id: result.reference_id,
      tracking_id: result.tracking_id,
      order_id: result.order_id,
      ...(ownedCartId ? { cart_id: ownedCartId } : {}),
    },
  })
}
