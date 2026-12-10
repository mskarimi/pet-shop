import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  readSepAttemptReconciliation, recordSepAttemptReconciliation, sepAttemptReconciliationInput,
} from "../../../../../workflows/order/sep-attempt-reconciliation"
import { isSepEvidenceOperator } from "../../../../../workflows/order/sep-operator-evidence"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const actorId = req.auth_context.actor_id
  if (!isSepEvidenceOperator(actorId)) return res.status(403).json({ message: "SEP evidence permission required." })
  res.setHeader("Cache-Control", "no-store")
  return res.json(await readSepAttemptReconciliation(req.scope, req.params.id, actorId))
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const actorId = req.auth_context.actor_id
  if (!isSepEvidenceOperator(actorId)) return res.status(403).json({ message: "SEP evidence permission required." })
  const input = sepAttemptReconciliationInput.safeParse(req.body)
  if (!input.success) return res.status(400).json({ message: "Invalid SEP reconciliation action." })
  await recordSepAttemptReconciliation(req.scope, req.params.id, actorId, input.data)
  return res.status(204).send()
}
