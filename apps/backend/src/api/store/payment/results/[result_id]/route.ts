import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { PAYMENT_RESULT_MODULE } from "../../../../../modules/payment-result"
import PaymentResultService from "../../../../../modules/payment-result/service"
import { PAYMENT_RESULT_MESSAGES_FA, type PaymentResultStatus } from "../../../../../modules/payment-jibimo/status"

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
    const success = attempt.status === "applied" && Boolean(attempt.order_id)
    const status = success ? "success" : attempt.wallet_credit_transaction_id ? "wallet_credited" :
      attempt.status === "review" || attempt.local_recovery_held ? "review" : attempt.status === "released" ? "failed" : "pending"
    const message = status === "wallet_credited" ? "مبلغ پرداخت به کیف پول شما واریز شد." :
      status === "review" ? "پرداخت نیازمند بررسی است." : PAYMENT_RESULT_MESSAGES_FA[status]
    res.json({
      success, status, message, tracking_id: attempt.store_tracking_code ?? attempt.id,
      bank_tracking_id: attempt.bank_tracking_code,
      payment_review_required: Boolean(attempt.gateway_disputed_at),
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
