import { isExpiredUnpaidInquiry } from "./reconciliation-timing"
import { SEP_TRANSACTION_ID } from "./jibimo-client"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"

export const sepResolutionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("recheck") }).strict(),
  z.object({
    action: z.enum(["approve", "reject"]),
    decision_id: z.string().uuid(),
    evidence_call_id: z.string().trim().min(1).max(128),
    reason: z.string().trim().min(1).max(500),
  }).strict(),
])

export const sepCheckoutResolutionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("recheck") }).strict(),
  z.object({
    action: z.enum(["approve", "reject"]),
    decision_id: z.string().uuid(),
    evidence_call_id: z.string().trim().min(1).max(128),
    reason: z.string().trim().min(1).max(500),
  }).strict(),
  z.object({
    action: z.literal("recover_ownership"),
    decision_id: z.string().uuid(),
    trx: z.string().regex(SEP_TRANSACTION_ID),
    payable_link: z.string().trim().min(1).max(512),
    reason: z.string().trim().min(1).max(500),
  }).strict(),
])

export type SepResolutionInput = z.infer<typeof sepResolutionInput>
export type SepCheckoutResolutionInput = z.infer<typeof sepCheckoutResolutionInput>
export type SepDecision = Exclude<SepResolutionInput, { action: "recheck" }>

export function isSepResolutionOperator(actor: string, purpose: "checkout" | "wallet_top_up") {
  const grant = purpose === "checkout"
    ? process.env.SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS
    : process.env.SEP_WALLET_TOP_UP_RESOLUTION_OPERATOR_IDS
  return Boolean(actor && grant?.split(",").some((id) => id.trim() === actor))
}

export function resolutionConflict(): never {
  throw new MedusaError(MedusaError.Types.CONFLICT, "The attempt and provider evidence do not permit this resolution.")
}

export function replaySepDecision(saved: Record<string, unknown>, input: SepDecision, actor: string) {
  if (saved.actor_id !== actor || saved.decision_id !== input.decision_id ||
    saved.action !== input.action || saved.reason !== input.reason ||
    saved.evidence_call_id !== input.evidence_call_id) resolutionConflict()
  return saved
}

export function matchSepDecisionEvidence(
  observation: Record<string, unknown> | null,
  expected: { trx: string; amount: number; terminal: string | null },
  issuedAt: Date | null,
) {
  if (!observation || observation.outcome !== "response" || observation.trx !== expected.trx ||
    !Number.isSafeInteger(expected.amount) || expected.amount <= 0 || observation.amount !== expected.amount ||
    (observation.terminal !== null && observation.terminal !== expected.terminal)) resolutionConflict()
  const expiredUnpaid = typeof observation.dispatched_at === "string" &&
    isExpiredUnpaidInquiry(issuedAt, new Date(observation.dispatched_at), observation)
  const negativeState = observation.status === 0 && typeof observation.state === "number" &&
    [-3, -7, 102].includes(observation.state)
    ? observation.state
    : null
  return {
    observation,
    expiredUnpaid,
    negativeState,
    paid: observation.status === 1 && (observation.state === 100 || observation.state === 101),
    unpaid: expiredUnpaid || negativeState !== null || (observation.status === 0 && observation.state !== 99 &&
      observation.original_request_closed === true && observation.no_outstanding_payment === true),
  }
}

export {
  evaluateSepResolutionControls,
  type SepResolutionGrantState,
} from "./resolution-controls"
