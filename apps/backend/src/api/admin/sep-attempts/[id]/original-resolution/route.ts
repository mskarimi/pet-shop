import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { SepCheckoutResolutionInput } from "../../../../../modules/payment-sep/operator-resolution"
import { isSepResolutionOperator } from "../../../../../modules/payment-sep/operator-resolution"
import {
  getCheckoutSepResolutionEligibility,
  resolveOriginalCheckoutSep,
} from "../../../../../workflows/cart/resolve-original-sep"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const hasGrant = isSepResolutionOperator(req.auth_context.actor_id, "checkout")
  return res.json(await getCheckoutSepResolutionEligibility(req.scope, req.params.id, hasGrant))
}

export async function POST(req: AuthenticatedMedusaRequest<SepCheckoutResolutionInput>, res: MedusaResponse) {
  const actor = req.auth_context.actor_id
  if (!isSepResolutionOperator(actor, "checkout")) {
    return res.status(403).json({ message: "Original payment resolution permission required." })
  }
  res.setHeader("Cache-Control", "no-store")
  const result = await resolveOriginalCheckoutSep(req.scope, req.params.id, actor, req.validatedBody)
  if ("recheck" in result) return res.json(result.recheck)
  return res.status(204).send()
}
