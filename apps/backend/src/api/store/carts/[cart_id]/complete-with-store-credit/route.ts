import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { getAuthenticatedCustomerId } from "../../../wallet-helpers"
import { completeCartWithStoreCreditWorkflow } from "../../../../../workflows/cart"

type CompleteWithStoreCreditBody = { reason?: string; quote_revision?: string }

export async function POST(req: MedusaRequest<CompleteWithStoreCreditBody>, res: MedusaResponse) {
  const customerId = getAuthenticatedCustomerId(req as any)
  const { result } = await completeCartWithStoreCreditWorkflow(req.scope).run({
    input: {
      cart_id: req.params.cart_id,
      customer_id: customerId,
      reason: req.validatedBody?.reason ?? req.body?.reason ?? "wallet_payment",
      quote_revision: req.validatedBody?.quote_revision ?? req.body?.quote_revision,
      cart_fields: req.queryConfig?.fields,
    },
  })

  res.setHeader("Cache-Control", "no-store")
  if (result.quote_conflict) {
    res.status(409).json(result.quote_conflict)
    return
  }

  res.status(result.already_completed ? 200 : 201).json(result)
}
