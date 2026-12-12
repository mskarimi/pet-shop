import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { CART_COMPLETED_MESSAGE, refreshOpenCartPricingWorkflow } from "../../../../../workflows/cart"

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { result } = await refreshOpenCartPricingWorkflow(req.scope).run({
    input: {
      cart_id: req.params.id,
      actor_id: req.auth_context?.actor_id ?? null,
      allowed_sales_channel_ids: req.publishable_key_context?.sales_channel_ids,
      cart_fields: req.queryConfig?.fields,
    },
  })

  res.setHeader("Cache-Control", "no-store")
  if (result.completed) {
    res.status(409).json({
      type: "conflict",
      code: "cart_completed",
      message: CART_COMPLETED_MESSAGE,
    })
    return
  }

  const { completed: _completed, ...payload } = result
  res.status(200).json(payload)
}
