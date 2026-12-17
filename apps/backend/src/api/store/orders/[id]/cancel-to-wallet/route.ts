import { AuthenticatedMedusaRequest, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { cancellationEligibility, cancelOrderToWalletWorkflow } from "../../../../../workflows/order-cancellation"

type CancelToWalletBody = { reason?: string }

export async function POST(req: MedusaRequest<CancelToWalletBody>, res: MedusaResponse) {
  const customerId = (req as unknown as { auth_context?: { actor_id?: string } }).auth_context?.actor_id
  if (!customerId) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "برای لغو سفارش ابتدا وارد حساب کاربری شوید.")
  }

  const { result } = await cancelOrderToWalletWorkflow(req.scope).run({
    input: {
      order_id: req.params.id,
      customer_id: customerId,
      reason: req.validatedBody?.reason ?? req.body?.reason,
    },
  })

  res.status(200).json({
    success: true,
    order_id: result.order_id,
    status: result.status,
    already_processed: result.already_processed,
    payment_source: result.payment_source,
    refund: result.refund,
    store_credit: result.store_credit,
  })
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const eligible = await cancellationEligibility(req.scope, {
    order_id: req.params.id, customer_id: req.auth_context.actor_id,
  })
  res.setHeader("Cache-Control", "no-store")
  res.json({ eligible })
}
