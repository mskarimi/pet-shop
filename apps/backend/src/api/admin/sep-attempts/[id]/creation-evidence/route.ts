import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { readSepCreationEvidence, recordSepCreationEvidence } from "../../../../../workflows/order/sep-creation-evidence"
import { isSepEvidenceOperator } from "../../../../../workflows/order/sep-operator-evidence"

const evidenceInput = z.object({
  reason: z.string().trim().min(1).max(500),
  evidence_reference: z.string().trim().regex(/^[A-Za-z0-9_-]{1,128}$/),
}).strict()

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  if (!isSepEvidenceOperator(req.auth_context.actor_id)) return res.status(403).json({ message: "SEP evidence permission required." })
  res.setHeader("Cache-Control", "no-store")
  return res.json(await readSepCreationEvidence(req.scope, req.params.id))
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const actorId = req.auth_context.actor_id
  if (!isSepEvidenceOperator(actorId)) return res.status(403).json({ message: "SEP evidence permission required." })
  const input = evidenceInput.safeParse(req.body)
  if (!input.success) return res.status(400).json({ message: "Invalid SEP creation evidence reference." })
  await recordSepCreationEvidence(req.scope, req.params.id, actorId, input.data)
  return res.status(204).send()
}
