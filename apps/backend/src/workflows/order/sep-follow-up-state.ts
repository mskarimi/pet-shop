import { z } from "zod"

export const SEP_FOLLOW_UP_TIMEOUT_MS = 10_000
export const SEP_INQUIRY_SPACING_MS = 30_000
const slotOffsets = [0, 30_000, 120_000]

const qualifying = z.enum(["timeout", "connection", "temporary_outage"])
const result = z.union([
  qualifying,
  z.enum(["authentication", "invalid_response", "unknown", "matching", "discrepancy", "abandoned"]),
])
export type SepInquiryResult = z.infer<typeof result>

const state = z.object({
  automatic: z.array(z.object({ call_id: z.string(), started_at: z.string(), result: result.nullable() })).max(slotOffsets.length),
  closed: z.boolean(),
  uncertain: z.boolean(),
  last_started_at: z.string().optional(),
  active: z.object({ call_id: z.string(), expires_at: z.string(), automatic: z.boolean() }).optional(),
  operator: z.object({ actor_id: z.string(), reason: z.string(), queued_at: z.string(), run_at: z.string() }).optional(),
  matching_call_id: z.string().optional(),
  financial_review: z.object({
    call_id: z.string(), at: z.string(), order_id: z.string(), gateway_transaction_id: z.string(),
    cancellation_id: z.string().nullable(), cancellation_credit_transaction_id: z.string().nullable(),
  }).optional(),
})
export type SepFollowUpState = z.infer<typeof state>

export function readSepFollowUpState(value: unknown): SepFollowUpState {
  return value == null ? { automatic: [], closed: false, uncertain: false } : state.parse(value)
}

export function qualifiesForApproval(result: unknown) {
  return qualifying.safeParse(result).success
}

export function automaticFollowUpAt(state: SepFollowUpState, due: Date) {
  if (state.closed || state.automatic.length >= slotOffsets.length) return null
  const earliest = due.getTime() + slotOffsets[state.automatic.length]
  const last = state.last_started_at ? Date.parse(state.last_started_at) + SEP_INQUIRY_SPACING_MS : earliest
  return new Date(Math.max(last, earliest))
}

export function hasThreeQualifyingFailures(state: SepFollowUpState) {
  return state.closed && !state.active && !state.operator && !state.uncertain &&
    state.automatic.length === slotOffsets.length && state.automatic.every(({ result }) => qualifiesForApproval(result))
}
