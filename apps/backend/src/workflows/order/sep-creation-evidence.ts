import type { MedusaContainer } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"
import { checkoutAdmissions } from "../cart/admission"
import { withSepAttempt } from "../cart/start-fixture-sep"

async function heldAttempt(container: MedusaContainer, id: string) {
  const attempt = await checkoutAdmissions(container).retrieveCheckoutAdmission(id)
  if (attempt.method !== "sep" || !attempt.active || attempt.status !== "review" ||
    !attempt.gateway_request_started_at || attempt.gateway_transaction_id) {
    throw new MedusaError(MedusaError.Types.CONFLICT, "Attempt is not held for an unknown SEP creation outcome.")
  }
  return attempt
}

export async function readSepCreationEvidence(container: MedusaContainer, id: string) {
  const attempt = await heldAttempt(container, id)
  return {
    attempt_id: attempt.id,
    cart_id: attempt.cart_id,
    amount: MathBN.convert(attempt.amount ?? 0).toNumber(),
    currency_code: attempt.currency_code,
    request_started_at: attempt.gateway_request_started_at,
    expected_terminal: attempt.gateway_expected_terminal,
    reason: "unknown_link_creation",
    evidence_references: attempt.operator_evidence?.creation_references ?? [],
  }
}

export async function recordSepCreationEvidence(
  container: MedusaContainer, id: string, actorId: string, input: { reason: string; evidence_reference: string },
) {
  await withSepAttempt(container, id, async () => {
    const attempt = await heldAttempt(container, id)
    const previous = attempt.operator_evidence
    const entries: unknown[] = Array.isArray(previous?.creation_references) ? previous.creation_references : []
    if (entries.some((entry) => entry && typeof entry === "object" &&
      "actor_id" in entry && entry.actor_id === actorId && "reason" in entry && entry.reason === input.reason &&
      "evidence_reference" in entry && entry.evidence_reference === input.evidence_reference)) return
    await checkoutAdmissions(container).updateCheckoutAdmissions({
      id, operator_evidence: { ...previous, creation_references: [
        ...entries, { ...input, actor_id: actorId, at: new Date().toISOString(), outcome: "held" },
      ] },
    })
  })
}
