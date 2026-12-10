import type { MedusaContainer } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"
import { fixtureSepEnabled } from "../../modules/payment-sep/fixture-gateway"
import { liveSepEnabled } from "../../modules/payment-sep/jibimo-client"
import { checkoutAdmissions } from "../cart/admission"
import { withSepAttempt } from "../cart/start-fixture-sep"
import { findSepCancellationSettlement } from "./reconcile-sep-settlement"
import { sepConfirmationObservation } from "./sep-attempt-read"
import { readSepFollowUpState, SEP_INQUIRY_SPACING_MS } from "./sep-follow-up-state"
import { orderShipmentDecision, withOrderSettlement } from "./shipment-permission"

import type { SepShipmentReadiness } from "./sep-shipment-contract"

const reason = z.string().trim().min(1).max(500)
export const sepEvidenceAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("annotate_terminal"), reason, terminal_code: z.string().trim().regex(/^[0-9]{1,32}$/) }).strict(),
  z.object({ action: z.literal("retry_inquiry"), reason }).strict(),
  z.object({ action: z.literal("reconcile_settlement"), reason }).strict(),
  z.object({
    action: z.literal("approve_shipment"), reason,
    evidence_reference: z.string().trim().min(1).max(250),
    trx: z.string().regex(/^[A-Za-z0-9_+=-]{1,128}$/),
    amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    terminal_code: z.string().regex(/^[0-9]{1,32}$/).nullable(),
  }).strict(),
])

export function isSepEvidenceOperator(actorId: string) {
  return Boolean(actorId && process.env.SEP_EVIDENCE_OPERATOR_IDS?.split(",").some((id) => id.trim() === actorId))
}

type Decision = Awaited<ReturnType<typeof orderShipmentDecision>>

async function availableActions(container: MedusaContainer, decision: Decision, now: Date) {
  const { attempt } = decision
  const control = readSepFollowUpState(attempt?.follow_up_control)
  const confirmation = attempt ? await sepConfirmationObservation(container, attempt) : null
  return {
    annotate_terminal: Boolean(attempt?.status === "applied" && confirmation?.value.terminal === null &&
      !attempt.operator_evidence?.terminal_annotation),
    retry_inquiry: Boolean(attempt?.status === "applied" && attempt.follow_up_due_at &&
      attempt.follow_up_due_at <= now && !control.operator && !control.active &&
      (control.closed || attempt.follow_up_passed_at) &&
      (attempt.gateway_expected_terminal ? liveSepEnabled() : fixtureSepEnabled())),
    approve_shipment: decision.manualApprovalAvailable,
  }
}

export async function readSepShipment(container: MedusaContainer, orderId: string, actorId: string): Promise<SepShipmentReadiness> {
  return withOrderSettlement(container, orderId, async () => {
    const decision = await orderShipmentDecision(container, orderId)
    const { attempt } = decision
    const operator = isSepEvidenceOperator(actorId)
    const manual = attempt?.operator_evidence?.manual_shipment_approval
    return {
      sep: decision.sep,
      eligible: decision.reason === null,
      reason: decision.reason,
      basis: decision.basis,
      follow_up_due_at: attempt?.follow_up_due_at?.toISOString() ?? null,
      next_check_at: attempt?.next_check_at?.toISOString() ?? null,
      latest_inquiry: decision.inquiry,
      attempt_id: attempt?.id ?? null,
      operator_evidence: operator ? attempt?.operator_evidence ?? null : null,
      manual_shipment_approval: manual && typeof manual === "object" && !Array.isArray(manual) ? manual as Record<string, unknown> : null,
      financial_review: readSepFollowUpState(attempt?.follow_up_control).financial_review ?? null,
      approval_payment: operator && decision.manualApprovalAvailable && attempt?.gateway_transaction_id ? {
        trx: attempt.gateway_transaction_id, amount: MathBN.convert(attempt.amount ?? 0).toNumber(),
        terminal_code: attempt.gateway_terminal_code,
      } : null,
      actions: operator ? await availableActions(container, decision, new Date()) :
        { annotate_terminal: false, retry_inquiry: false, approve_shipment: false },
    }
  })
}

export async function recordSepOperatorAction(
  container: MedusaContainer, orderId: string, actorId: string, input: z.infer<typeof sepEvidenceAction>,
) {
  if (!isSepEvidenceOperator(actorId)) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "SEP evidence permission required.")
  const initial = await orderShipmentDecision(container, orderId)
  if (!initial.attempt) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "No applied SEP attempt for this order.")
  const attemptId = initial.attempt.id
  // Scheduler and operator actions take these locks in the same order.
  const result = await withSepAttempt(container, attemptId, () => withOrderSettlement(container, orderId, async () => {
    const decision = await orderShipmentDecision(container, orderId)
    const attempt = decision.attempt
    const now = new Date()
    if (!attempt || attempt.id !== attemptId) throw new MedusaError(MedusaError.Types.CONFLICT, "SEP attempt changed.")
    const previous = attempt.operator_evidence
    const audit = { actor_id: actorId, at: now.toISOString(), reason: input.reason }
    const admissions = checkoutAdmissions(container)
    if (input.action === "annotate_terminal") {
      const original = previous?.terminal_annotation
      if (original && typeof original === "object" && "terminal_code" in original && "actor_id" in original && "reason" in original &&
        original.terminal_code === input.terminal_code && original.actor_id === actorId && original.reason === input.reason) return
      const confirmation = await sepConfirmationObservation(container, attempt)
      if (confirmation?.value.terminal !== null || original) {
        throw new MedusaError(MedusaError.Types.CONFLICT, "Terminal evidence is already recorded.")
      }
      await admissions.updateCheckoutAdmissions({
        id: attemptId, operator_evidence: { ...previous, terminal_annotation: {
          ...audit, terminal_code: input.terminal_code, confirmation_call_id: confirmation.call_id,
        } },
      })
      return
    }
    if (input.action === "reconcile_settlement") {
      const settlement = decision.reason === "settlement"
        ? await findSepCancellationSettlement(container, attempt, orderId)
        : null
      const entries: unknown[] = Array.isArray(previous?.settlement_checks) ? previous.settlement_checks : []
      const check = {
        ...audit, outcome: settlement ? "matched" : "held",
        references: {
          attempt_id: attemptId, order_id: orderId,
          ...(attempt.gateway_transaction_id && { gateway_transaction_id: attempt.gateway_transaction_id }),
          ...(attempt.payment_id && { payment_id: attempt.payment_id }),
          ...settlement?.references,
        },
      }
      const replay = entries.some((entry) => {
        const parsed = z.object({
          actor_id: z.string(), reason: z.string(), outcome: z.string(), references: z.record(z.string(), z.string()),
        }).safeParse(entry)
        return parsed.success && parsed.data.actor_id === actorId && parsed.data.reason === input.reason &&
          parsed.data.outcome === check.outcome && Object.keys(parsed.data.references).length === Object.keys(check.references).length &&
          Object.entries(check.references).every(([key, value]) => parsed.data.references[key] === value)
      })
      if (!replay) await admissions.updateCheckoutAdmissions({
        id: attemptId, operator_evidence: { ...previous, settlement_checks: [...entries, check] },
      })
      if (!settlement) return "settlement_held" as const
      await settlement.complete()
      return
    }
    const control = readSepFollowUpState(attempt.follow_up_control)
    if (input.action === "approve_shipment") {
      const { action: _action, ...comparison } = input
      const original = previous?.manual_shipment_approval
      if (original && typeof original === "object" &&
        Object.entries({ ...comparison, actor_id: actorId }).every(([key, value]) => Object.entries(original).some(
          ([field, recorded]) => field === key && recorded === value,
        ))) return
      if (!decision.manualApprovalAvailable || original || !attempt.payment_id ||
        input.trx !== attempt.gateway_transaction_id || !MathBN.eq(input.amount, attempt.amount ?? 0) ||
        (input.terminal_code !== null && input.terminal_code !== attempt.gateway_expected_terminal)) {
        throw new MedusaError(MedusaError.Types.CONFLICT, "Manual shipment approval requires three qualifying failures and matching payment evidence.")
      }
      await admissions.updateCheckoutAdmissions({
        id: attemptId, manual_shipment_approved_at: now,
        operator_evidence: { ...previous, manual_shipment_approval: {
          ...audit, ...comparison, attempt_id: attemptId, order_id: orderId, payment_id: attempt.payment_id,
          inquiry_call_ids: control.automatic.map(({ call_id }) => call_id),
        } },
      })
      return
    }

    if (control.operator) return
    if (!(await availableActions(container, decision, now)).retry_inquiry) {
      throw new MedusaError(MedusaError.Types.CONFLICT, "Inquiry is not due or requires review.")
    }
    const earliest = control.last_started_at ? Date.parse(control.last_started_at) + SEP_INQUIRY_SPACING_MS : now.getTime()
    const runAt = new Date(Math.max(now.getTime(), earliest))
    const operator = { actor_id: actorId, reason: input.reason, queued_at: now.toISOString(), run_at: runAt.toISOString() }
    const retryHistory: unknown[] = Array.isArray(previous?.inquiry_retries) ? previous.inquiry_retries : []
    await admissions.updateCheckoutAdmissions({
      id: attemptId, next_check_at: runAt, follow_up_control: { ...control, closed: true, operator },
      operator_evidence: { ...previous, inquiry_retries: [...retryHistory, operator] },
    })
  }))
  if (result === "settlement_held") throw new MedusaError(MedusaError.Types.CONFLICT, "Matching settlement evidence is required.")
}
