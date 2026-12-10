import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  isSepEvidenceOperator, readSepShipment, recordSepOperatorAction, sepEvidenceAction,
} from "../../../../../workflows/order/sep-operator-evidence"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  return res.json(await readSepShipment(req.scope, req.params.id, req.auth_context.actor_id))
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const actorId = req.auth_context.actor_id
  if (!isSepEvidenceOperator(actorId)) return res.status(403).json({ message: "SEP evidence permission required." })
  const input = sepEvidenceAction.safeParse(req.body)
  if (!input.success) return res.status(400).json({ message: "Invalid SEP evidence action." })
  await recordSepOperatorAction(req.scope, req.params.id, actorId, input.data)
  return res.status(204).send()
}
