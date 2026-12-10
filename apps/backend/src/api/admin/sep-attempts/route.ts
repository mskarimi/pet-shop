import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listSepAttempts, sepAttemptQuery } from "../../../workflows/order/sep-attempt-read"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const query = sepAttemptQuery.safeParse(req.query)
  if (!query.success) return res.status(400).json({ message: "Invalid SEP attempt filters." })
  return res.json(await listSepAttempts(req.scope, query.data))
}
