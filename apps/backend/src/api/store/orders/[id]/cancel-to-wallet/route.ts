import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { cancelOrderToWalletWorkflow } from "../../../../../workflows/order-cancellation"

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

  res.status(200).json({ success: true, ...result })
}
