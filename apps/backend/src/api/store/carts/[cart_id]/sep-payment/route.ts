import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { startSepWorkflow } from "../../../../../workflows/cart/start-fixture-sep"

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { result } = await startSepWorkflow(req.scope).run({
    input: { cart_id: req.params.cart_id, customer_id: req.auth_context.actor_id },
  })
  res.setHeader("Cache-Control", "no-store")
  res.json(result)
}
