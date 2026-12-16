import { SepGatewayError } from "../jibimo-client"
import {
  canCallbackPromoteSepSlot,
  claimSepSlot,
  classifySepHttp424,
  finalizeSepSlot,
  readSepReconciliationState,
} from "../reconciliation-policy"
import {
  isWithinSepVerifyWindow,
  SEP_VERIFY_WINDOW_MS,
  sepVerifyDeadline,
} from "../reconciliation-timing"

describe("SEP reconciliation policy (ORDER-9/10 & TOPUP-9/10)", () => {
  const issuedAt = new Date("2026-12-16T10:00:00.000Z")
  const expiresAt = new Date("2026-12-16T10:10:00.000Z")

  it("executes the full 5-slot sequence: 3 ordinary (3rd bank error) -> 1 bank-error retry < +11 (0/0) -> 1 reserved fallback >= +11", () => {
    let state = readSepReconciliationState(null)
    let completed = 0

    // Ordinary slot 1: inconclusive timeout -> ordinary:2
    const c1 = claimSepSlot({ inquirySlotsCompleted: completed, inquirySlotStartedAt: null, inquirySlotReclaimed: false, state, now: new Date("2026-12-16T10:02:00.000Z") })
    expect(c1).toMatchObject({ action: "claim", slot_id: "ordinary:1", kind: "ordinary" })
    if (c1.action !== "claim") throw new Error("unexpected")
    const f1 = finalizeSepSlot({
      slot: { slot_id: c1.slot_id, kind: c1.kind, started_at: c1.startedAt, reclaimed: c1.reclaimed },
      inquirySlotsCompleted: completed,
      state: c1.nextState,
      linkIssuedAt: issuedAt,
      linkExpiresAt: expiresAt,
      observedAt: new Date("2026-12-16T10:02:02.000Z"),
      result: { kind: "inconclusive", outcome: "timeout" },
    })
    expect(f1.disposition).toBe("retry")
    expect(f1.inquirySlotsCompleted).toBe(1)
    expect(f1.state.pending_slot).toMatchObject({ slot_id: "ordinary:2", kind: "ordinary" })
    state = f1.state
    completed = f1.inquirySlotsCompleted

    // Ordinary slot 2: inconclusive connection -> ordinary:3
    const c2 = claimSepSlot({ inquirySlotsCompleted: completed, inquirySlotStartedAt: null, inquirySlotReclaimed: false, state, now: new Date("2026-12-16T10:03:00.000Z") })
    expect(c2).toMatchObject({ action: "claim", slot_id: "ordinary:2", kind: "ordinary" })
    if (c2.action !== "claim") throw new Error("unexpected")
    const f2 = finalizeSepSlot({
      slot: { slot_id: c2.slot_id, kind: c2.kind, started_at: c2.startedAt, reclaimed: c2.reclaimed },
      inquirySlotsCompleted: completed,
      state: c2.nextState,
      linkIssuedAt: issuedAt,
      linkExpiresAt: expiresAt,
      observedAt: new Date("2026-12-16T10:03:02.000Z"),
      result: { kind: "inconclusive", outcome: "connection" },
    })
    expect(f2.disposition).toBe("retry")
    expect(f2.inquirySlotsCompleted).toBe(2)
    expect(f2.state.pending_slot).toMatchObject({ slot_id: "ordinary:3", kind: "ordinary" })
    state = f2.state
    completed = f2.inquirySlotsCompleted

    // Ordinary slot 3: first qualifying bank error (-4) -> extra slot bank_error_retry:1 scheduled +15s (or longer backoff) before +11
    const c3 = claimSepSlot({ inquirySlotsCompleted: completed, inquirySlotStartedAt: null, inquirySlotReclaimed: false, state, now: new Date("2026-12-16T10:05:00.000Z") })
    expect(c3).toMatchObject({ action: "claim", slot_id: "ordinary:3", kind: "ordinary" })
    if (c3.action !== "claim") throw new Error("unexpected")
    const errObserved = new Date("2026-12-16T10:05:01.000Z")
    const f3 = finalizeSepSlot({
      slot: { slot_id: c3.slot_id, kind: c3.kind, started_at: c3.startedAt, reclaimed: c3.reclaimed },
      inquirySlotsCompleted: completed,
      state: c3.nextState,
      linkIssuedAt: issuedAt,
      linkExpiresAt: expiresAt,
      observedAt: errObserved,
      retryAfterMs: 25_000,
      result: { kind: "qualifying_bank_error", httpStatus: 200, stateCode: -4 },
    })
    expect(f3.disposition).toBe("retry")
    expect(f3.inquirySlotsCompleted).toBe(3)
    expect(f3.nextCheckAt!.getTime()).toBe(errObserved.getTime() + 25_000)
    expect(f3.nextCheckAt!.getTime()).toBeLessThan(issuedAt.getTime() + 11 * 60_000)
    expect(f3.state.pending_slot).toMatchObject({ slot_id: "bank_error_retry:1", kind: "bank_error_retry" })
    expect(f3.state.bank_error_count).toBe(1)
    state = f3.state
    completed = f3.inquirySlotsCompleted

    // Callback during bank_error_retry or backoff cannot promote or reset deadline
    expect(canCallbackPromoteSepSlot({
      callbackReceivedAt: null,
      inFlight: false,
      inquirySlotsCompleted: completed,
      state,
      now: new Date(errObserved.getTime() + 5_000),
    })).toBe(false)

    // Slot 4 (bank_error_retry:1) runs before +11 and gets matching 0/0 -> allocates ONE reserved_fallback:1 at +11
    const c4 = claimSepSlot({ inquirySlotsCompleted: completed, inquirySlotStartedAt: null, inquirySlotReclaimed: false, state, now: f3.nextCheckAt! })
    expect(c4).toMatchObject({ action: "claim", slot_id: "bank_error_retry:1", kind: "bank_error_retry" })
    if (c4.action !== "claim") throw new Error("unexpected")
    const f4 = finalizeSepSlot({
      slot: { slot_id: c4.slot_id, kind: c4.kind, started_at: c4.startedAt, reclaimed: c4.reclaimed },
      inquirySlotsCompleted: completed,
      state: c4.nextState,
      linkIssuedAt: issuedAt,
      linkExpiresAt: expiresAt,
      observedAt: new Date("2026-12-16T10:05:27.000Z"),
      result: { kind: "early_unpaid_zero" },
    })
    expect(f4.disposition).toBe("retry")
    expect(f4.inquirySlotsCompleted).toBe(3)
    expect(f4.nextCheckAt!.getTime()).toBe(issuedAt.getTime() + 11 * 60_000)
    expect(f4.state.pending_slot).toMatchObject({ slot_id: "reserved_fallback:1", kind: "reserved_fallback" })
    expect(f4.state.bank_error_retry_finalized).toBe(true)
    expect(f4.state.reserved_fallback_slot_id).toBe("reserved_fallback:1")
    state = f4.state

    // Callback during reserved_fallback cannot promote
    expect(canCallbackPromoteSepSlot({
      callbackReceivedAt: null,
      inFlight: false,
      inquirySlotsCompleted: completed,
      state,
      now: new Date("2026-12-16T10:06:00.000Z"),
    })).toBe(false)

    // Reclaim on reserved_fallback reuses exact slot_id without adding another slot
    const c5Start = new Date("2026-12-16T10:11:00.000Z")
    const c5 = claimSepSlot({ inquirySlotsCompleted: completed, inquirySlotStartedAt: null, inquirySlotReclaimed: false, state, now: c5Start })
    expect(c5).toMatchObject({ action: "claim", slot_id: "reserved_fallback:1", kind: "reserved_fallback", reclaimed: false })
    if (c5.action !== "claim") throw new Error("unexpected")
    const c5Reclaim = claimSepSlot({
      inquirySlotsCompleted: completed,
      inquirySlotStartedAt: c5Start,
      inquirySlotReclaimed: false,
      state: c5.nextState,
      now: new Date("2026-12-16T10:11:31.000Z"),
    })
    expect(c5Reclaim).toMatchObject({ action: "claim", slot_id: "reserved_fallback:1", kind: "reserved_fallback", reclaimed: true })
    if (c5Reclaim.action !== "claim") throw new Error("unexpected")

    // Slot 5 ends as expired_unpaid at +11; 5 total slots recorded and reserved fallback cannot reschedule
    const f5 = finalizeSepSlot({
      slot: { slot_id: c5Reclaim.slot_id, kind: c5Reclaim.kind, started_at: c5Reclaim.startedAt, reclaimed: c5Reclaim.reclaimed },
      inquirySlotsCompleted: completed,
      state: c5Reclaim.nextState,
      linkIssuedAt: issuedAt,
      linkExpiresAt: expiresAt,
      observedAt: new Date("2026-12-16T10:11:32.000Z"),
      result: { kind: "negative_closed", terminalOutcome: "expired_unpaid", stateCode: 0 },
    })
    expect(f5.disposition).toBe("unpaid")
    expect(f5.terminalOutcome).toBe("expired_unpaid")
    expect(f5.state.slots).toHaveLength(5)
    expect(f5.state.reserved_fallback_finalized).toBe(true)

    expect(claimSepSlot({
      inquirySlotsCompleted: f5.inquirySlotsCompleted,
      inquirySlotStartedAt: null,
      inquirySlotReclaimed: false,
      state: f5.state,
      now: new Date("2026-12-16T10:12:00.000Z"),
    })).toEqual({ action: "review", reason: "inquiry_slots_exhausted" })
  })

  it("reuses ordinary slots for bank-error retry when slot 1 or 2 errors and closes on second mixed bank error", () => {
    const initial = readSepReconciliationState(null)
    const c1 = claimSepSlot({ inquirySlotsCompleted: 0, inquirySlotStartedAt: null, inquirySlotReclaimed: false, state: initial, now: issuedAt })
    if (c1.action !== "claim") throw new Error("unexpected")
    const observed1 = new Date("2026-12-16T10:01:00.000Z")
    const f1 = finalizeSepSlot({
      slot: { slot_id: c1.slot_id, kind: c1.kind, started_at: c1.startedAt, reclaimed: c1.reclaimed },
      inquirySlotsCompleted: 0,
      state: c1.nextState,
      linkIssuedAt: issuedAt,
      linkExpiresAt: expiresAt,
      observedAt: observed1,
      result: { kind: "qualifying_bank_error", httpStatus: 424 },
    })
    expect(f1.disposition).toBe("retry")
    expect(f1.nextCheckAt!.getTime()).toBe(observed1.getTime() + 15_000)
    expect(f1.state.pending_slot).toMatchObject({ slot_id: "ordinary:2", kind: "bank_error_retry" })

    const c2 = claimSepSlot({ inquirySlotsCompleted: f1.inquirySlotsCompleted, inquirySlotStartedAt: null, inquirySlotReclaimed: false, state: f1.state, now: f1.nextCheckAt! })
    if (c2.action !== "claim") throw new Error("unexpected")
    const f2 = finalizeSepSlot({
      slot: { slot_id: c2.slot_id, kind: c2.kind, started_at: c2.startedAt, reclaimed: c2.reclaimed },
      inquirySlotsCompleted: f1.inquirySlotsCompleted,
      state: c2.nextState,
      linkIssuedAt: issuedAt,
      linkExpiresAt: expiresAt,
      observedAt: new Date("2026-12-16T10:01:16.000Z"),
      result: { kind: "qualifying_bank_error", httpStatus: 200, stateCode: -6 },
    })
    expect(f2.disposition).toBe("unpaid")
    expect(f2.terminalOutcome).toBe("bank_error_unpaid")
    expect(f2.state.bank_error_count).toBe(2)
  })

  it("does not allow reserved_fallback to replenish bank-error retry", () => {
    const state = {
      ...readSepReconciliationState(null),
      pending_slot: { slot_id: "reserved_fallback:1", kind: "reserved_fallback" as const, due_at: "2026-12-16T10:11:00.000Z", backoff_until: null },
      reserved_fallback_slot_id: "reserved_fallback:1",
    }
    const c = claimSepSlot({ inquirySlotsCompleted: 3, inquirySlotStartedAt: null, inquirySlotReclaimed: false, state, now: new Date("2026-12-16T10:11:00.000Z") })
    if (c.action !== "claim") throw new Error("unexpected")
    const f = finalizeSepSlot({
      slot: { slot_id: c.slot_id, kind: c.kind, started_at: c.startedAt, reclaimed: c.reclaimed },
      inquirySlotsCompleted: 3,
      state: c.nextState,
      linkIssuedAt: issuedAt,
      linkExpiresAt: expiresAt,
      observedAt: new Date("2026-12-16T10:11:01.000Z"),
      result: { kind: "qualifying_bank_error", httpStatus: 424 },
    })
    expect(f.disposition).toBe("review")
  })

  it("classifies bodyless 424 as qualifying and conflicting 424 partial fields as conflict", () => {
    const expected = { trx: "trx_1", amount: 50_000, terminal: "123456" }
    expect(classifySepHttp424(new SepGatewayError("unknown", 424, "temporary_outage"), expected)).toBe("qualifying")
    expect(classifySepHttp424(new SepGatewayError("unknown", 424, "temporary_outage", false, undefined, 0, {
      trx: "trx_1", amount: 50_000, terminal: "123456",
    }), expected)).toBe("qualifying")
    expect(classifySepHttp424(new SepGatewayError("unknown", 424, "temporary_outage", false, undefined, 0, {
      trx: "trx_other",
    }), expected)).toBe("conflict")
    expect(classifySepHttp424(new SepGatewayError("unknown", 424, "temporary_outage", false, undefined, 0, {
      amount: 50_001,
    }), expected)).toBe("conflict")
    expect(classifySepHttp424(new SepGatewayError("unknown", 424, "temporary_outage", false, undefined, 0, {
      terminal: "999999",
    }), expected)).toBe("conflict")
    expect(classifySepHttp424(new SepGatewayError("unknown", 424, "temporary_outage", false, undefined, 0, {
      invalid_supplied_field: true,
    }), expected)).toBe("conflict")
    expect(classifySepHttp424(new SepGatewayError("unknown", 503, "temporary_outage"), expected)).toBe("none")
  })

  it("computes the 30-minute Verify deadline strictly from callback receipt", () => {
    const cbAt = new Date("2026-12-16T10:00:00.000Z")
    expect(sepVerifyDeadline(null)).toBeNull()
    expect(sepVerifyDeadline(undefined)).toBeNull()
    const deadline = sepVerifyDeadline(cbAt)
    expect(deadline?.getTime()).toBe(cbAt.getTime() + SEP_VERIFY_WINDOW_MS)
    expect(sepVerifyDeadline(cbAt.toISOString())?.getTime()).toBe(cbAt.getTime() + 30 * 60_000)

    expect(isWithinSepVerifyWindow(null, cbAt)).toBe(false)
    expect(isWithinSepVerifyWindow(cbAt, new Date(deadline!.getTime() - 1))).toBe(true)
    expect(isWithinSepVerifyWindow(cbAt, deadline!)).toBe(false)
    expect(isWithinSepVerifyWindow(cbAt, new Date(deadline!.getTime() + 1))).toBe(false)
  })

  it("handles verify_window_elapsed across remaining, exhausted, bank-error, and reserved fallback slots", () => {
    const cbBoundary = new Date("2026-12-16T10:30:00.000Z")
    const c1 = claimSepSlot({
      inquirySlotsCompleted: 0, inquirySlotStartedAt: null, inquirySlotReclaimed: false,
      state: readSepReconciliationState(null), now: cbBoundary,
    })
    if (c1.action !== "claim") throw new Error("unexpected")
    const f1 = finalizeSepSlot({
      slot: { slot_id: c1.slot_id, kind: c1.kind, started_at: c1.startedAt, reclaimed: c1.reclaimed },
      inquirySlotsCompleted: 0,
      state: c1.nextState,
      linkIssuedAt: issuedAt,
      linkExpiresAt: expiresAt,
      observedAt: cbBoundary,
      retryAfterMs: 25_000,
      result: { kind: "inconclusive", outcome: "verify_window_elapsed", httpStatus: 200, stateCode: 99, status: 0 },
    })
    expect(f1.disposition).toBe("retry")
    expect(f1.inquirySlotsCompleted).toBe(1)
    expect(f1.nextCheckAt!.getTime()).toBe(cbBoundary.getTime() + 25_000)
    expect(f1.state.pending_slot).toMatchObject({ slot_id: "ordinary:2", kind: "ordinary" })

    const c3 = claimSepSlot({
      inquirySlotsCompleted: 2, inquirySlotStartedAt: null, inquirySlotReclaimed: false,
      state: readSepReconciliationState(null), now: cbBoundary,
    })
    if (c3.action !== "claim") throw new Error("unexpected")
    const f3 = finalizeSepSlot({
      slot: { slot_id: c3.slot_id, kind: c3.kind, started_at: c3.startedAt, reclaimed: c3.reclaimed },
      inquirySlotsCompleted: 2,
      state: c3.nextState,
      linkIssuedAt: issuedAt,
      linkExpiresAt: expiresAt,
      observedAt: cbBoundary,
      result: { kind: "inconclusive", outcome: "verify_window_elapsed", httpStatus: 200, stateCode: 99, status: 0 },
    })
    expect(f3.disposition).toBe("review")
    expect(f3.inquirySlotsCompleted).toBe(3)
    expect(f3.nextCheckAt).toBeNull()
  })
})
