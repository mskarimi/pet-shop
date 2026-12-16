import type { SepGatewayError } from "./jibimo-client"
import { SEP_INQUIRY_SLOT_LIMIT, sepNextInquiry } from "./reconciliation-timing"

export type SepSlotKind = "ordinary" | "bank_error_retry" | "reserved_fallback"

export type SepSlotRecord = {
  slot_id: string
  kind: SepSlotKind
  started_at: string
  completed_at: string
  reclaimed: boolean
  outcome: string
  http_status?: number | null
  state?: number | null
  status?: number | null
  bank_error?: boolean
}

export type SepPendingSlot = {
  slot_id: string
  kind: SepSlotKind
  due_at: string
  backoff_until: string | null
}

export type SepActiveSlot = {
  slot_id: string
  kind: SepSlotKind
  started_at: string
  reclaimed: boolean
}

export type SepTerminalOutcome =
  | "paid"
  | "canceled"
  | "verify_expired"
  | "expired_unpaid"
  | "reversed_unpaid"
  | "bank_error_unpaid"
  | "unpaid"

export type SepReconciliationState = {
  bank_error_count: number
  bank_error_first_slot_id: string | null
  bank_error_retry_slot_id: string | null
  bank_error_retry_finalized: boolean
  reserved_fallback_slot_id: string | null
  reserved_fallback_due_at: string | null
  reserved_fallback_finalized: boolean
  pending_slot: SepPendingSlot | null
  active_slot: SepActiveSlot | null
  slots: SepSlotRecord[]
  backoff_until: string | null
  ownership_review_required: boolean
  ownership_recovered_at: string | null
  ownership_recovery: Record<string, unknown> | null
  terminal_outcome: SepTerminalOutcome | null
  provider_state_code: number | null
}

const VALID_SLOT_KINDS = new Set<SepSlotKind>(["ordinary", "bank_error_retry", "reserved_fallback"])

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value))
}

function asStringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null
}

export function readSepReconciliationState(raw: Record<string, unknown> | null | undefined): SepReconciliationState {
  const source = isRecord(raw) ? raw : {}
  const pending = isRecord(source.pending_slot) &&
    typeof source.pending_slot.slot_id === "string" &&
    VALID_SLOT_KINDS.has(source.pending_slot.kind as SepSlotKind) &&
    typeof source.pending_slot.due_at === "string"
    ? {
        slot_id: source.pending_slot.slot_id,
        kind: source.pending_slot.kind as SepSlotKind,
        due_at: source.pending_slot.due_at,
        backoff_until: asStringOrNull(source.pending_slot.backoff_until),
      }
    : null
  const active = isRecord(source.active_slot) &&
    typeof source.active_slot.slot_id === "string" &&
    VALID_SLOT_KINDS.has(source.active_slot.kind as SepSlotKind) &&
    typeof source.active_slot.started_at === "string"
    ? {
        slot_id: source.active_slot.slot_id,
        kind: source.active_slot.kind as SepSlotKind,
        started_at: source.active_slot.started_at,
        reclaimed: source.active_slot.reclaimed === true,
      }
    : null
  const slots = Array.isArray(source.slots)
    ? source.slots.filter((entry): entry is SepSlotRecord =>
        isRecord(entry) &&
        typeof entry.slot_id === "string" &&
        VALID_SLOT_KINDS.has(entry.kind as SepSlotKind) &&
        typeof entry.started_at === "string" &&
        typeof entry.completed_at === "string" &&
        typeof entry.outcome === "string",
      )
    : []

  return {
    bank_error_count: typeof source.bank_error_count === "number" && Number.isInteger(source.bank_error_count)
      ? Math.max(0, source.bank_error_count)
      : 0,
    bank_error_first_slot_id: asStringOrNull(source.bank_error_first_slot_id),
    bank_error_retry_slot_id: asStringOrNull(source.bank_error_retry_slot_id),
    bank_error_retry_finalized: source.bank_error_retry_finalized === true,
    reserved_fallback_slot_id: asStringOrNull(source.reserved_fallback_slot_id),
    reserved_fallback_due_at: asStringOrNull(source.reserved_fallback_due_at),
    reserved_fallback_finalized: source.reserved_fallback_finalized === true,
    pending_slot: pending,
    active_slot: active,
    slots,
    backoff_until: asStringOrNull(source.backoff_until),
    ownership_review_required: source.ownership_review_required === true,
    ownership_recovered_at: asStringOrNull(source.ownership_recovered_at),
    ownership_recovery: isRecord(source.ownership_recovery) ? source.ownership_recovery : null,
    terminal_outcome: asStringOrNull(source.terminal_outcome) as SepTerminalOutcome | null,
    provider_state_code: typeof source.provider_state_code === "number" && Number.isInteger(source.provider_state_code)
      ? source.provider_state_code
      : null,
  }
}

export function classifySepHttp424(
  error: SepGatewayError,
  expected: { trx: string; amount: number; terminal: string | null },
): "none" | "qualifying" | "conflict" {
  if (error.status !== 424) return "none"
  const partial = error.partialEvidence
  if (!partial) return "qualifying"
  if (partial.invalid_supplied_field) return "conflict"
  if (partial.trx != null && partial.trx !== expected.trx) return "conflict"
  if (partial.amount != null && partial.amount !== expected.amount) return "conflict"
  if (partial.terminal != null && partial.terminal !== expected.terminal) return "conflict"
  return "qualifying"
}

export function canCallbackPromoteSepSlot(input: {
  callbackReceivedAt: Date | null
  inFlight: boolean
  inquirySlotsCompleted: number
  state: SepReconciliationState
  now: Date
}): boolean {
  if (input.callbackReceivedAt !== null || input.inFlight) return false
  if (input.state.ownership_review_required) return false
  if (input.inquirySlotsCompleted >= SEP_INQUIRY_SLOT_LIMIT) return false
  if (input.state.pending_slot?.kind === "bank_error_retry") return false
  if (input.state.pending_slot?.kind === "reserved_fallback") return false
  if (input.state.backoff_until) {
    const backoffMs = Date.parse(input.state.backoff_until)
    if (Number.isFinite(backoffMs) && backoffMs > input.now.getTime()) return false
  }
  return true
}

export type ClaimedSepSlot =
  | {
      action: "claim"
      slot_id: string
      kind: SepSlotKind
      reclaimed: boolean
      startedAt: Date
      nextState: SepReconciliationState
    }
  | {
      action: "review"
      reason: "slot_reclaim_exhausted" | "inquiry_slots_exhausted" | "slot_already_finalized"
    }

export function claimSepSlot(input: {
  inquirySlotsCompleted: number
  inquirySlotStartedAt: Date | null
  inquirySlotReclaimed: boolean
  state: SepReconciliationState
  now: Date
}): ClaimedSepSlot {
  const { state, now } = input
  if (state.active_slot || input.inquirySlotStartedAt) {
    if (state.active_slot?.reclaimed || input.inquirySlotReclaimed) {
      return { action: "review", reason: "slot_reclaim_exhausted" }
    }
    const slotId = state.active_slot?.slot_id ??
      state.pending_slot?.slot_id ??
      `ordinary:${Math.min(SEP_INQUIRY_SLOT_LIMIT, input.inquirySlotsCompleted + 1)}`
    const kind: SepSlotKind = state.active_slot?.kind ?? state.pending_slot?.kind ?? "ordinary"
    const startedAtIso = state.active_slot?.started_at ?? input.inquirySlotStartedAt?.toISOString() ?? now.toISOString()
    return {
      action: "claim",
      slot_id: slotId,
      kind,
      reclaimed: true,
      startedAt: new Date(startedAtIso),
      nextState: {
        ...state,
        active_slot: { slot_id: slotId, kind, started_at: startedAtIso, reclaimed: true },
      },
    }
  }

  let slotId: string
  let kind: SepSlotKind
  if (state.pending_slot) {
    if (state.pending_slot.kind === "reserved_fallback" && state.reserved_fallback_finalized) {
      return { action: "review", reason: "slot_already_finalized" }
    }
    if (state.pending_slot.kind === "bank_error_retry" && state.bank_error_retry_finalized) {
      return { action: "review", reason: "slot_already_finalized" }
    }
    slotId = state.pending_slot.slot_id
    kind = state.pending_slot.kind
  } else if (input.inquirySlotsCompleted < SEP_INQUIRY_SLOT_LIMIT) {
    slotId = `ordinary:${input.inquirySlotsCompleted + 1}`
    kind = "ordinary"
  } else {
    return { action: "review", reason: "inquiry_slots_exhausted" }
  }

  const startedAtIso = now.toISOString()
  return {
    action: "claim",
    slot_id: slotId,
    kind,
    reclaimed: false,
    startedAt: now,
    nextState: {
      ...state,
      active_slot: { slot_id: slotId, kind, started_at: startedAtIso, reclaimed: false },
    },
  }
}

export type SepSlotOutcome =
  | { kind: "confirmed_paid"; stateCode: number }
  | { kind: "negative_closed"; terminalOutcome: Exclude<SepTerminalOutcome, "paid" | "bank_error_unpaid">; stateCode?: number | null }
  | { kind: "qualifying_bank_error"; httpStatus?: number | null; stateCode?: number | null }
  | { kind: "early_unpaid_zero" }
  | { kind: "inconclusive"; outcome: string; httpStatus?: number | null; stateCode?: number | null; status?: number | null }
  | { kind: "escalate_review"; outcome: string; httpStatus?: number | null; stateCode?: number | null; status?: number | null }

export type FinalizedSepSlot = {
  disposition: "paid" | "unpaid" | "retry" | "review"
  terminalOutcome: SepTerminalOutcome | null
  nextCheckAt: Date | null
  inquirySlotsCompleted: number
  state: SepReconciliationState
}

const FALLBACK_DELAY_MS = 11 * 60_000
const RETRY_DELAY_MS = 15_000

export function finalizeSepSlot(input: {
  slot: { slot_id: string; kind: SepSlotKind; started_at: Date; reclaimed: boolean }
  inquirySlotsCompleted: number
  state: SepReconciliationState
  linkIssuedAt: Date | null
  linkExpiresAt: Date | null
  observedAt: Date
  retryAfterMs?: number
  result: SepSlotOutcome
}): FinalizedSepSlot {
  const { slot, state, linkIssuedAt, linkExpiresAt, observedAt, result } = input
  const retryAfterMs = Math.max(0, input.retryAfterMs ?? 0)
  const backoffUntil = retryAfterMs > 0 ? new Date(observedAt.getTime() + retryAfterMs).toISOString() : null
  const nextOrdinaryCompleted = slot.slot_id.startsWith("ordinary:")
    ? Math.min(
        SEP_INQUIRY_SLOT_LIMIT,
        Math.max(input.inquirySlotsCompleted, Number(slot.slot_id.split(":")[1]) || input.inquirySlotsCompleted + 1),
      )
    : input.inquirySlotsCompleted

  const recordOutcome =
    result.kind === "confirmed_paid" ? "paid" :
    result.kind === "negative_closed" ? result.terminalOutcome :
    result.kind === "qualifying_bank_error" ? "qualifying_bank_error" :
    result.kind === "early_unpaid_zero" ? "early_unpaid_zero" :
    result.outcome

  const slotRecord: SepSlotRecord = {
    slot_id: slot.slot_id,
    kind: slot.kind,
    started_at: slot.started_at.toISOString(),
    completed_at: observedAt.toISOString(),
    reclaimed: slot.reclaimed,
    outcome: recordOutcome,
    ...(result.kind === "qualifying_bank_error"
      ? { http_status: result.httpStatus ?? null, state: result.stateCode ?? null, bank_error: true }
      : result.kind === "confirmed_paid"
        ? { http_status: 200, state: result.stateCode, status: 1 }
        : result.kind === "negative_closed"
          ? { http_status: 200, state: result.stateCode ?? null, status: 0 }
          : result.kind === "early_unpaid_zero"
            ? { http_status: 200, state: 0, status: 0 }
            : { http_status: result.httpStatus ?? null, state: result.stateCode ?? null, status: result.status ?? null }),
  }

  const baseState: SepReconciliationState = {
    ...state,
    active_slot: null,
    pending_slot: null,
    backoff_until: backoffUntil,
    bank_error_retry_finalized: state.bank_error_retry_finalized || slot.kind === "bank_error_retry",
    reserved_fallback_finalized: state.reserved_fallback_finalized || slot.kind === "reserved_fallback",
    slots: [...state.slots.slice(-9), slotRecord],
  }

  if (result.kind === "confirmed_paid") {
    return {
      disposition: "paid",
      terminalOutcome: "paid",
      nextCheckAt: observedAt,
      inquirySlotsCompleted: nextOrdinaryCompleted,
      state: { ...baseState, terminal_outcome: "paid", provider_state_code: result.stateCode },
    }
  }

  if (result.kind === "negative_closed") {
    return {
      disposition: "unpaid",
      terminalOutcome: result.terminalOutcome,
      nextCheckAt: null,
      inquirySlotsCompleted: nextOrdinaryCompleted,
      state: {
        ...baseState,
        terminal_outcome: result.terminalOutcome,
        provider_state_code: result.stateCode ?? null,
      },
    }
  }

  if (result.kind === "escalate_review") {
    return {
      disposition: "review",
      terminalOutcome: null,
      nextCheckAt: null,
      inquirySlotsCompleted: nextOrdinaryCompleted,
      state: { ...baseState, provider_state_code: result.stateCode ?? null },
    }
  }

  if (result.kind === "qualifying_bank_error") {
    const newCount = state.bank_error_count + 1
    if (newCount >= 2) {
      return {
        disposition: "unpaid",
        terminalOutcome: "bank_error_unpaid",
        nextCheckAt: null,
        inquirySlotsCompleted: nextOrdinaryCompleted,
        state: {
          ...baseState,
          bank_error_count: newCount,
          terminal_outcome: "bank_error_unpaid",
          provider_state_code: result.stateCode ?? null,
        },
      }
    }
    if (slot.kind === "reserved_fallback" || state.bank_error_retry_finalized) {
      return {
        disposition: "review",
        terminalOutcome: null,
        nextCheckAt: null,
        inquirySlotsCompleted: nextOrdinaryCompleted,
        state: {
          ...baseState,
          bank_error_count: newCount,
          provider_state_code: result.stateCode ?? null,
        },
      }
    }

    const dueAt = new Date(observedAt.getTime() + Math.max(RETRY_DELAY_MS, retryAfterMs))
    const retrySlotId = nextOrdinaryCompleted < SEP_INQUIRY_SLOT_LIMIT
      ? `ordinary:${nextOrdinaryCompleted + 1}`
      : "bank_error_retry:1"

    return {
      disposition: "retry",
      terminalOutcome: null,
      nextCheckAt: dueAt,
      inquirySlotsCompleted: nextOrdinaryCompleted,
      state: {
        ...baseState,
        bank_error_count: newCount,
        bank_error_first_slot_id: state.bank_error_first_slot_id ?? slot.slot_id,
        bank_error_retry_slot_id: retrySlotId,
        pending_slot: {
          slot_id: retrySlotId,
          kind: "bank_error_retry",
          due_at: dueAt.toISOString(),
          backoff_until: backoffUntil,
        },
        provider_state_code: result.stateCode ?? null,
      },
    }
  }

  if (result.kind === "early_unpaid_zero") {
    if (slot.kind === "reserved_fallback") {
      return {
        disposition: "review",
        terminalOutcome: null,
        nextCheckAt: null,
        inquirySlotsCompleted: nextOrdinaryCompleted,
        state: baseState,
      }
    }
    const fallbackAt = linkIssuedAt ? linkIssuedAt.getTime() + FALLBACK_DELAY_MS : 0
    const dueAt = linkIssuedAt
      ? new Date(Math.max(fallbackAt, observedAt.getTime() + Math.max(RETRY_DELAY_MS, retryAfterMs)))
      : sepNextInquiry(observedAt, linkExpiresAt, retryAfterMs)
    if (nextOrdinaryCompleted < SEP_INQUIRY_SLOT_LIMIT) {
      const nextSlotId = `ordinary:${nextOrdinaryCompleted + 1}`
      return {
        disposition: "retry",
        terminalOutcome: null,
        nextCheckAt: dueAt,
        inquirySlotsCompleted: nextOrdinaryCompleted,
        state: {
          ...baseState,
          pending_slot: {
            slot_id: nextSlotId,
            kind: "ordinary",
            due_at: dueAt.toISOString(),
            backoff_until: backoffUntil,
          },
        },
      }
    }
    if (slot.kind === "bank_error_retry" && !state.reserved_fallback_finalized) {
      const reservedId = state.reserved_fallback_slot_id ?? "reserved_fallback:1"
      return {
        disposition: "retry",
        terminalOutcome: null,
        nextCheckAt: dueAt,
        inquirySlotsCompleted: nextOrdinaryCompleted,
        state: {
          ...baseState,
          reserved_fallback_slot_id: reservedId,
          reserved_fallback_due_at: dueAt.toISOString(),
          pending_slot: {
            slot_id: reservedId,
            kind: "reserved_fallback",
            due_at: dueAt.toISOString(),
            backoff_until: backoffUntil,
          },
        },
      }
    }
    return {
      disposition: "review",
      terminalOutcome: null,
      nextCheckAt: null,
      inquirySlotsCompleted: nextOrdinaryCompleted,
      state: baseState,
    }
  }

  // Inconclusive outcome
  if (slot.kind === "reserved_fallback" || nextOrdinaryCompleted >= SEP_INQUIRY_SLOT_LIMIT) {
    return {
      disposition: "review",
      terminalOutcome: null,
      nextCheckAt: null,
      inquirySlotsCompleted: nextOrdinaryCompleted,
      state: baseState,
    }
  }

  const dueAt = sepNextInquiry(observedAt, linkExpiresAt, retryAfterMs)
  const nextSlotId = `ordinary:${nextOrdinaryCompleted + 1}`
  return {
    disposition: "retry",
    terminalOutcome: null,
    nextCheckAt: dueAt,
    inquirySlotsCompleted: nextOrdinaryCompleted,
    state: {
      ...baseState,
      pending_slot: {
        slot_id: nextSlotId,
        kind: "ordinary",
        due_at: dueAt.toISOString(),
        backoff_until: backoffUntil,
      },
    },
  }
}
