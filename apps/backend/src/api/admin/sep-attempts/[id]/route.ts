import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readSepAttempt } from "../../../../workflows/order/sep-attempt-read"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  return res.json(await readSepAttempt(req.scope, req.params.id))
}
