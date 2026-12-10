import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { listEligibleSepOrders } from "../../../workflows/order/sep-shipment-worklist"

const filters = z.object({
  cursor: z.string().regex(/^ckad_[A-Za-z0-9]+$/).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
})

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const query = filters.safeParse(req.query)
  if (!query.success) return res.status(400).json({ message: "Invalid shipment worklist filters." })
  return res.json(await listEligibleSepOrders(req.scope, query.data.cursor, query.data.limit))
}
