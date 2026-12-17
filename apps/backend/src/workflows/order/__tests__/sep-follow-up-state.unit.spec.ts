import {
  applyTwoCheckOutcome,
  automaticFollowUpAt,
  createTwoCheckFollowUpState,
  hasThreeQualifyingFailures,
  isSepFollowUpTerminalUnpaid,
  isTwoCheckFollowUpState,
  nextTwoCheckDueAt,
  nextTwoCheckPendingIndex,
  readSepFollowUpState,
  SEP_TWO_CHECK_FIRST_OFFSET_MS,
  SEP_TWO_CHECK_MIN_SPACING_MS,
  SEP_TWO_CHECK_SECOND_OFFSET_MS,
} from "../sep-follow-up-state"

describe("SEP two-check follow-up state machine (ORDER-23 & ORDER-24)", () => {
  const t0 = new Date("2026-12-17T10:00:00.000Z")

  it("initializes cycle 1 checkpoints at +30m and +60m from first verified observation", () => {
    const state = createTwoCheckFollowUpState(t0)
    expect(isTwoCheckFollowUpState(state)).toBe(true)
    expect(isSepFollowUpTerminalUnpaid(state)).toBe(false)
    expect(state.cycle).toBe(1)
    expect(state.cycle_started_at).toBe(t0.toISOString())
    expect(state.checkpoints[0]).toMatchObject({
      index: 1,
      id: "c1_p1",
      due_at: new Date(t0.getTime() + SEP_TWO_CHECK_FIRST_OFFSET_MS).toISOString(),
      outcome: null,
      result: null,
    })
    expect(state.checkpoints[1]).toMatchObject({
      index: 2,
      id: "c1_p2",
      due_at: new Date(t0.getTime() + SEP_TWO_CHECK_SECOND_OFFSET_MS).toISOString(),
      outcome: null,
      result: null,
    })
    expect(nextTwoCheckPendingIndex(state)).toBe(1)
    expect(nextTwoCheckDueAt(state)?.toISOString()).toBe(new Date(t0.getTime() + 30 * 60_000).toISOString())
  })

  it("enforces both minute 60 and >=30m dispatch spacing after a delayed first check", () => {
    const initial = createTwoCheckFollowUpState(t0)

    // On-time dispatch at +30m -> check 2 due at +60m
    const onTimeDispatch = new Date(t0.getTime() + 30 * 60_000)
    const afterOnTime = applyTwoCheckOutcome(initial, {
      checkpointIndex: 1,
      callId: "call_1",
      dispatchedAt: onTimeDispatch,
      completedAt: onTimeDispatch,
      outcome: "success",
      result: "matching",
    })
    expect(afterOnTime.nextCheckAt?.toISOString()).toBe(new Date(t0.getTime() + 60 * 60_000).toISOString())

    // Delayed dispatch at +45m -> check 2 due at +75m (not +60m)
    const delayed45 = new Date(t0.getTime() + 45 * 60_000)
    const after45 = applyTwoCheckOutcome(initial, {
      checkpointIndex: 1,
      callId: "call_1",
      dispatchedAt: delayed45,
      completedAt: new Date(delayed45.getTime() + 500),
      outcome: "success",
      result: "matching",
    })
    expect(nextTwoCheckPendingIndex(after45.state)).toBe(2)
    expect(after45.nextCheckAt?.toISOString()).toBe(
      new Date(delayed45.getTime() + SEP_TWO_CHECK_MIN_SPACING_MS).toISOString(),
    )

    // Delayed past +60m (+70m) -> check 1 never counts as check 2; check 2 due at +100m
    const delayed70 = new Date(t0.getTime() + 70 * 60_000)
    const after70 = applyTwoCheckOutcome(initial, {
      checkpointIndex: 1,
      callId: "call_1",
      dispatchedAt: delayed70,
      completedAt: delayed70,
      outcome: "success",
      result: "matching",
    })
    expect(after70.state.outcome).toBeUndefined()
    expect(nextTwoCheckPendingIndex(after70.state)).toBe(2)
    expect(after70.nextCheckAt?.toISOString()).toBe(new Date(delayed70.getTime() + 30 * 60_000).toISOString())
  })

  it("extends checkpoint eligibility by provider backoff", () => {
    const initial = createTwoCheckFollowUpState(t0)
    const cp1At = new Date(t0.getTime() + 30 * 60_000)
    const after1 = applyTwoCheckOutcome(initial, {
      checkpointIndex: 1,
      callId: "call_1",
      dispatchedAt: cp1At,
      completedAt: cp1At,
      outcome: "failed",
      result: "temporary_outage",
      retryAfterMs: 40 * 60_000,
    })
    expect(after1.nextCheckAt?.toISOString()).toBe(new Date(cp1At.getTime() + 40 * 60_000).toISOString())
  })

  it("handles all four outcome matrix sequences and repeated cycles", () => {
    const initial = createTwoCheckFollowUpState(t0)
    const cp1At = new Date(t0.getTime() + 30 * 60_000)
    const cp2At = new Date(t0.getTime() + 60 * 60_000)

    // 1. Success -> Success => Permitted
    const s1 = applyTwoCheckOutcome(initial, {
      checkpointIndex: 1, callId: "c1", dispatchedAt: cp1At, completedAt: cp1At, outcome: "success", result: "matching",
    }).state
    const s1s2 = applyTwoCheckOutcome(s1, {
      checkpointIndex: 2, callId: "c2", dispatchedAt: cp2At, completedAt: cp2At, outcome: "success", result: "matching",
    })
    expect(s1s2.state.outcome).toBe("permitted")
    expect(s1s2.state.matching_call_ids).toEqual(["c1", "c2"])
    expect(s1s2.nextCheckAt).toBeNull()

    // 2. Success -> Failed => Terminal unpaid
    const s1f2 = applyTwoCheckOutcome(s1, {
      checkpointIndex: 2, callId: "c2f", dispatchedAt: cp2At, completedAt: cp2At, outcome: "failed", result: "timeout",
    })
    expect(isSepFollowUpTerminalUnpaid(s1f2.state)).toBe(true)
    expect(s1f2.state.terminal_unpaid).toMatchObject({
      sequence: "success_then_failed",
      cycle: 1,
      first_call_id: "c1",
      second_call_id: "c2f",
      order_canceled_at: null,
      status_updated_at: null,
    })

    // 3. Failed -> Failed => Terminal unpaid
    const f1 = applyTwoCheckOutcome(initial, {
      checkpointIndex: 1, callId: "c1f", dispatchedAt: cp1At, completedAt: cp1At, outcome: "failed", result: "connection",
    }).state
    const f1f2 = applyTwoCheckOutcome(f1, {
      checkpointIndex: 2, callId: "c2f2", dispatchedAt: cp2At, completedAt: cp2At, outcome: "failed", result: "invalid_response",
    })
    expect(isSepFollowUpTerminalUnpaid(f1f2.state)).toBe(true)
    expect(f1f2.state.terminal_unpaid?.sequence).toBe("failed_then_failed")

    // 4. Failed -> Success => Replacement +30/+60 cycle from persisted check 2 completion time
    const cp2Done = new Date(cp2At.getTime() + 1_234)
    const f1s2 = applyTwoCheckOutcome(f1, {
      checkpointIndex: 2, callId: "c2s", dispatchedAt: cp2At, completedAt: cp2Done, outcome: "success", result: "matching",
    })
    expect(f1s2.state.outcome).toBeUndefined()
    expect(f1s2.state.cycle).toBe(2)
    expect(f1s2.state.cycle_started_at).toBe(cp2Done.toISOString())
    expect(f1s2.state.history).toHaveLength(1)
    expect(f1s2.state.history[0]).toMatchObject({
      cycle: 1,
      outcome: "repeat_cycle",
      decided_at: cp2Done.toISOString(),
    })
    expect(f1s2.state.checkpoints[0].id).toBe("c2_p1")
    expect(f1s2.state.checkpoints[0].due_at).toBe(new Date(cp2Done.getTime() + 30 * 60_000).toISOString())
    expect(f1s2.state.checkpoints[1].due_at).toBe(new Date(cp2Done.getTime() + 60 * 60_000).toISOString())
    expect(f1s2.nextCheckAt?.toISOString()).toBe(new Date(cp2Done.getTime() + 30 * 60_000).toISOString())
  })

  it("preserves legacy 24-hour parsing and slot calculations", () => {
    const emptyLegacy = readSepFollowUpState(null)
    expect(isTwoCheckFollowUpState(emptyLegacy)).toBe(false)
    if (isTwoCheckFollowUpState(emptyLegacy)) throw new Error("Expected legacy state")
    expect(automaticFollowUpAt(emptyLegacy, t0)).toEqual(t0)

    const threeFailures = readSepFollowUpState({
      automatic: [
        { call_id: "1", started_at: t0.toISOString(), result: "timeout" },
        { call_id: "2", started_at: t0.toISOString(), result: "connection" },
        { call_id: "3", started_at: t0.toISOString(), result: "temporary_outage" },
      ],
      closed: true,
      uncertain: false,
    })
    expect(isTwoCheckFollowUpState(threeFailures)).toBe(false)
    if (!isTwoCheckFollowUpState(threeFailures)) {
      expect(hasThreeQualifyingFailures(threeFailures)).toBe(true)
    }
  })
})
