import { z } from "zod"

export const SEP_FOLLOW_UP_TIMEOUT_MS = 10_000
export const SEP_INQUIRY_SPACING_MS = 30_000
export const SEP_TWO_CHECK_FIRST_OFFSET_MS = 30 * 60_000
export const SEP_TWO_CHECK_SECOND_OFFSET_MS = 60 * 60_000
export const SEP_TWO_CHECK_MIN_SPACING_MS = 30 * 60_000
export const SEP_LEGACY_FOLLOW_UP_MS = 24 * 60 * 60_000

const qualifying = z.enum(["timeout", "connection", "temporary_outage"])
const result = z.union([
  qualifying,
  z.enum(["authentication", "invalid_response", "unknown", "matching", "discrepancy", "abandoned"]),
])
export type SepInquiryResult = z.infer<typeof result>

const financialReviewSchema = z.object({
  call_id: z.string(),
  at: z.string(),
  order_id: z.string(),
  gateway_transaction_id: z.string(),
  cancellation_id: z.string().nullable(),
  cancellation_credit_transaction_id: z.string().nullable(),
})

const slotOffsets = [0, 30_000, 120_000]

const legacyStateSchema = z.object({
  schedule: z.literal("legacy_24h").optional(),
  automatic: z.array(z.object({ call_id: z.string(), started_at: z.string(), result: result.nullable() })).max(slotOffsets.length),
  closed: z.boolean(),
  uncertain: z.boolean(),
  last_started_at: z.string().optional(),
  active: z.object({ call_id: z.string(), expires_at: z.string(), automatic: z.boolean() }).optional(),
  operator: z.object({ actor_id: z.string(), reason: z.string(), queued_at: z.string(), run_at: z.string() }).optional(),
  matching_call_id: z.string().optional(),
  financial_review: financialReviewSchema.optional(),
})

const twoCheckOutcomeSchema = z.enum(["success", "failed"])
export type TwoCheckOutcome = z.infer<typeof twoCheckOutcomeSchema>

const twoCheckCheckpointSchema = z.object({
  index: z.union([z.literal(1), z.literal(2)]),
  id: z.string(),
  due_at: z.string(),
  call_id: z.string().nullable(),
  dispatched_at: z.string().nullable(),
  completed_at: z.string().nullable(),
  outcome: twoCheckOutcomeSchema.nullable(),
  result: result.nullable(),
})
export type TwoCheckCheckpoint = z.infer<typeof twoCheckCheckpointSchema>

const twoCheckCycleRecordSchema = z.object({
  cycle: z.number().int().min(1),
  started_at: z.string(),
  checkpoints: z.tuple([twoCheckCheckpointSchema, twoCheckCheckpointSchema]),
  outcome: z.literal("repeat_cycle"),
  decided_at: z.string(),
})
export type TwoCheckCycleRecord = z.infer<typeof twoCheckCycleRecordSchema>

const twoCheckTerminalUnpaidSchema = z.object({
  decided_at: z.string(),
  cycle: z.number().int().min(1),
  sequence: z.enum(["success_then_failed", "failed_then_failed"]),
  first_call_id: z.string(),
  second_call_id: z.string(),
  order_canceled_at: z.string().nullable(),
  status_updated_at: z.string().nullable(),
  last_error: z.string().nullable().optional(),
})

const twoCheckStateSchema = z.object({
  schedule: z.literal("two_check_30_60"),
  cycle: z.number().int().min(1),
  cycle_started_at: z.string(),
  checkpoints: z.tuple([twoCheckCheckpointSchema, twoCheckCheckpointSchema]),
  history: z.array(twoCheckCycleRecordSchema),
  active: z
    .object({
      cycle: z.number().int().min(1),
      checkpoint_index: z.union([z.literal(1), z.literal(2)]),
      checkpoint_id: z.string(),
      call_id: z.string(),
      started_at: z.string(),
      expires_at: z.string(),
    })
    .optional(),
  backoff_until: z.string().optional(),
  outcome: z.enum(["permitted", "terminal_unpaid"]).optional(),
  matching_call_id: z.string().optional(),
  matching_call_ids: z.tuple([z.string(), z.string()]).optional(),
  terminal_unpaid: twoCheckTerminalUnpaidSchema.optional(),
  financial_review: financialReviewSchema.optional(),
  closed: z.boolean(),
  uncertain: z.boolean(),
})

export type LegacySepFollowUpState = z.infer<typeof legacyStateSchema>
export type TwoCheckFollowUpState = z.infer<typeof twoCheckStateSchema>
export type SepFollowUpState = LegacySepFollowUpState | TwoCheckFollowUpState

export function isTwoCheckFollowUpState(state: SepFollowUpState | null | undefined): state is TwoCheckFollowUpState {
  return Boolean(state && "schedule" in state && state.schedule === "two_check_30_60")
}

export function isSepFollowUpTerminalUnpaid(state: SepFollowUpState | null | undefined): boolean {
  return isTwoCheckFollowUpState(state) && state.outcome === "terminal_unpaid"
}

export function readSepFollowUpState(value: unknown): SepFollowUpState {
  if (value == null) return { automatic: [], closed: false, uncertain: false }
  if (typeof value === "object" && "schedule" in value && (value as { schedule?: unknown }).schedule === "two_check_30_60") {
    return twoCheckStateSchema.parse(value)
  }
  return legacyStateSchema.parse(value)
}

export function qualifiesForApproval(resultValue: unknown) {
  return qualifying.safeParse(resultValue).success
}

export function automaticFollowUpAt(state: LegacySepFollowUpState, due: Date) {
  if (state.closed || state.automatic.length >= slotOffsets.length) return null
  const earliest = due.getTime() + slotOffsets[state.automatic.length]
  const last = state.last_started_at ? Date.parse(state.last_started_at) + SEP_INQUIRY_SPACING_MS : earliest
  return new Date(Math.max(last, earliest))
}

export function hasThreeQualifyingFailures(state: LegacySepFollowUpState) {
  return (
    state.closed &&
    !state.active &&
    !state.operator &&
    !state.uncertain &&
    state.automatic.length === slotOffsets.length &&
    state.automatic.every(({ result: r }) => qualifiesForApproval(r))
  )
}

export function createTwoCheckFollowUpState(
  cycleStartedAt: Date,
  cycle = 1,
  history: TwoCheckCycleRecord[] = [],
  backoffUntil?: string,
): TwoCheckFollowUpState {
  const startMs = cycleStartedAt.getTime()
  const cp1Due = new Date(startMs + SEP_TWO_CHECK_FIRST_OFFSET_MS).toISOString()
  const cp2Due = new Date(startMs + SEP_TWO_CHECK_SECOND_OFFSET_MS).toISOString()
  return {
    schedule: "two_check_30_60",
    cycle,
    cycle_started_at: cycleStartedAt.toISOString(),
    checkpoints: [
      {
        index: 1,
        id: `c${cycle}_p1`,
        due_at: cp1Due,
        call_id: null,
        dispatched_at: null,
        completed_at: null,
        outcome: null,
        result: null,
      },
      {
        index: 2,
        id: `c${cycle}_p2`,
        due_at: cp2Due,
        call_id: null,
        dispatched_at: null,
        completed_at: null,
        outcome: null,
        result: null,
      },
    ],
    history,
    active: undefined,
    backoff_until: backoffUntil,
    outcome: undefined,
    matching_call_id: undefined,
    matching_call_ids: undefined,
    terminal_unpaid: undefined,
    financial_review: undefined,
    closed: false,
    uncertain: false,
  }
}

export function nextTwoCheckPendingIndex(state: TwoCheckFollowUpState): 1 | 2 | null {
  if (state.outcome === "permitted" || state.outcome === "terminal_unpaid" || state.financial_review) return null
  if (state.checkpoints[0].outcome === null) return 1
  if (state.checkpoints[1].outcome === null) return 2
  return null
}

function maxTimestampMs(...candidates: Array<number | null | undefined>): number {
  let max = 0
  for (const value of candidates) {
    if (typeof value === "number" && Number.isFinite(value) && value > max) {
      max = value
    }
  }
  return max
}

export function nextTwoCheckDueAt(state: TwoCheckFollowUpState): Date | null {
  if (state.outcome === "permitted" || state.financial_review) return null
  if (state.outcome === "terminal_unpaid") {
    if (state.terminal_unpaid?.order_canceled_at && state.terminal_unpaid?.status_updated_at) return null
    const decidedMs = state.terminal_unpaid ? Date.parse(state.terminal_unpaid.decided_at) : Date.now()
    return new Date(Number.isFinite(decidedMs) ? decidedMs : Date.now())
  }
  const backoffMs = state.backoff_until ? Date.parse(state.backoff_until) : 0
  const [cp1, cp2] = state.checkpoints
  if (cp1.outcome === null) {
    return new Date(maxTimestampMs(Date.parse(cp1.due_at), backoffMs))
  }
  if (cp2.outcome === null) {
    const cp1DispatchMs = cp1.dispatched_at ? Date.parse(cp1.dispatched_at) : 0
    const minSpacingMs = cp1DispatchMs > 0 ? cp1DispatchMs + SEP_TWO_CHECK_MIN_SPACING_MS : 0
    return new Date(maxTimestampMs(Date.parse(cp2.due_at), minSpacingMs, backoffMs))
  }
  return null
}

export function applyTwoCheckOutcome(
  state: TwoCheckFollowUpState,
  input: {
    checkpointIndex: 1 | 2
    callId: string
    dispatchedAt: Date
    completedAt: Date
    outcome: TwoCheckOutcome
    result: SepInquiryResult
    retryAfterMs?: number
  },
): { state: TwoCheckFollowUpState; nextCheckAt: Date | null } {
  const retryAfterMs = Math.max(0, input.retryAfterMs ?? 0)
  const prevBackoffMs = state.backoff_until ? Date.parse(state.backoff_until) : 0
  const newBackoffMs = retryAfterMs > 0 ? input.completedAt.getTime() + retryAfterMs : 0
  const effectiveBackoffMs = maxTimestampMs(prevBackoffMs, newBackoffMs)
  const nextBackoffUntil =
    effectiveBackoffMs > input.completedAt.getTime() ? new Date(effectiveBackoffMs).toISOString() : undefined

  const cpIndex = input.checkpointIndex - 1
  const currentCp = state.checkpoints[cpIndex]
  const updatedCp: TwoCheckCheckpoint = {
    ...currentCp,
    call_id: input.callId,
    dispatched_at: input.dispatchedAt.toISOString(),
    completed_at: input.completedAt.toISOString(),
    outcome: input.outcome,
    result: input.result,
  }
  const checkpoints: [TwoCheckCheckpoint, TwoCheckCheckpoint] =
    input.checkpointIndex === 1 ? [updatedCp, state.checkpoints[1]] : [state.checkpoints[0], updatedCp]

  if (input.checkpointIndex === 1) {
    const nextState: TwoCheckFollowUpState = {
      ...state,
      checkpoints,
      active: undefined,
      ...(nextBackoffUntil ? { backoff_until: nextBackoffUntil } : { backoff_until: undefined }),
      closed: false,
      uncertain: false,
    }
    return { state: nextState, nextCheckAt: nextTwoCheckDueAt(nextState) }
  }

  const [cp1, cp2] = checkpoints
  if (cp1.outcome === "success" && cp2.outcome === "success") {
    const nextState: TwoCheckFollowUpState = {
      ...state,
      checkpoints,
      active: undefined,
      ...(nextBackoffUntil ? { backoff_until: nextBackoffUntil } : { backoff_until: undefined }),
      outcome: "permitted",
      matching_call_id: cp2.call_id!,
      matching_call_ids: [cp1.call_id!, cp2.call_id!],
      closed: true,
      uncertain: false,
    }
    return { state: nextState, nextCheckAt: null }
  }

  if (cp2.outcome === "failed") {
    const sequence = cp1.outcome === "success" ? "success_then_failed" : "failed_then_failed"
    const nextState: TwoCheckFollowUpState = {
      ...state,
      checkpoints,
      active: undefined,
      ...(nextBackoffUntil ? { backoff_until: nextBackoffUntil } : { backoff_until: undefined }),
      outcome: "terminal_unpaid",
      terminal_unpaid: {
        decided_at: input.completedAt.toISOString(),
        cycle: state.cycle,
        sequence,
        first_call_id: cp1.call_id!,
        second_call_id: cp2.call_id!,
        order_canceled_at: null,
        status_updated_at: null,
        last_error: null,
      },
      closed: true,
      uncertain: false,
    }
    return { state: nextState, nextCheckAt: input.completedAt }
  }

  // Failed first check followed by successful second check -> repeat +30/+60 cycle
  const completedCycle: TwoCheckCycleRecord = {
    cycle: state.cycle,
    started_at: state.cycle_started_at,
    checkpoints,
    outcome: "repeat_cycle",
    decided_at: input.completedAt.toISOString(),
  }
  const nextState = createTwoCheckFollowUpState(
    input.completedAt,
    state.cycle + 1,
    [...state.history, completedCycle],
    nextBackoffUntil,
  )
  return { state: nextState, nextCheckAt: nextTwoCheckDueAt(nextState) }
}
