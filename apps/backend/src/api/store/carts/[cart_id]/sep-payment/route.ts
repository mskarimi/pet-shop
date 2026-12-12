import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { startSepWorkflow } from "../../../../../workflows/cart/start-fixture-sep"

type StartSepBody = { quote_revision?: string }

export async function POST(req: AuthenticatedMedusaRequest<StartSepBody>, res: MedusaResponse) {
  const { result } = await startSepWorkflow(req.scope).run({
    input: {
      cart_id: req.params.cart_id,
      customer_id: req.auth_context.actor_id,
      quote_revision: req.validatedBody?.quote_revision,
      cart_fields: req.queryConfig?.fields,
    },
  })
  res.setHeader("Cache-Control", "no-store")
  if (result.status === "quote_changed" && result.quote_conflict) {
    res.status(409).json(result.quote_conflict)
    return
  }
  res.json(result)
}
