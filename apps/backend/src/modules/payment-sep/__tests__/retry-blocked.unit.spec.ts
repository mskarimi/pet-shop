import { evaluateSepResolutionControls } from "../resolution-controls"
import { sepPaymentAttemptBlocked } from "../retry-blocked"

describe("SEP explicit retry feedback", () => {
  const expiry = new Date("2026-12-15T12:10:00.000Z")
  const attempt = "attempt_fixture"

  it("rounds positive time up until the +11 Inquiry boundary", () => {
    expect(sepPaymentAttemptBlocked(attempt, expiry, new Date("2026-12-15T12:05:00.000Z"))).toMatchObject({
      attempt_id: attempt, code: "SEP_PAYMENT_ATTEMPT_BLOCKED", retry_wait_seconds: 360,
    })
    expect(sepPaymentAttemptBlocked(attempt, expiry, new Date("2026-12-15T12:10:58.999Z"))).toMatchObject({
      attempt_id: attempt, code: "SEP_PAYMENT_ATTEMPT_BLOCKED", retry_wait_seconds: 2,
    })
    expect(sepPaymentAttemptBlocked(attempt, expiry, new Date("2026-12-15T12:10:59.999Z")).retry_wait_seconds).toBe(1)
    expect(sepPaymentAttemptBlocked(attempt, expiry, new Date("2026-12-15T12:11:00.000Z")).retry_wait_seconds).toBeNull()
    expect(sepPaymentAttemptBlocked(attempt, expiry, new Date("2026-12-15T12:12:00.000Z")).retry_wait_seconds).toBeNull()
  })

  it("returns unresolved feedback when issuance timing is unavailable", () => {
    expect(sepPaymentAttemptBlocked(attempt, null)).toMatchObject({
      attempt_id: attempt, code: "SEP_PAYMENT_ATTEMPT_BLOCKED", retry_wait_seconds: null,
    })
  })

  it("enables Mark as unpaid only for open review with fresh eligible evidence and disables it on closed attempts", () => {
    expect(evaluateSepResolutionControls({
      can_resolve: true,
      has_resolution_permission: true,
      has_approve_permission: false,
      legacy: false,
      is_open_review: true,
      can_recheck: true,
      can_approve: false,
      can_mark_unpaid: true,
      eligible_evidence_call_id: "call_1",
    }, "call_1", "Expired unpaid", false)).toEqual({
      showApprove: false,
      recheckDisabled: false,
      approveDisabled: true,
      markUnpaidDisabled: false,
    })

    // Super Admin sees Approve enabled when paid evidence matches; checkout (has_approve_permission undefined) preserves Approve visibility.
    expect(evaluateSepResolutionControls({
      can_resolve: true,
      has_resolution_permission: true,
      has_approve_permission: true,
      legacy: false,
      is_open_review: true,
      can_recheck: true,
      can_approve: true,
      can_mark_unpaid: false,
      eligible_evidence_call_id: "call_paid",
    }, "call_paid", "Verified paid 100", false)).toEqual({
      showApprove: true,
      recheckDisabled: false,
      approveDisabled: false,
      markUnpaidDisabled: true,
    })

    // Closed attempt: recheck allowed, Mark as unpaid stays disabled even when evidenceId and reason are typed.
    expect(evaluateSepResolutionControls({
      can_resolve: true,
      has_resolution_permission: true,
      has_approve_permission: false,
      legacy: false,
      is_open_review: false,
      can_recheck: true,
      can_approve: false,
      can_mark_unpaid: false,
      eligible_evidence_call_id: null,
    }, "call_closed", "Operator typed text", false)).toEqual({
      showApprove: false,
      recheckDisabled: false,
      approveDisabled: true,
      markUnpaidDisabled: true,
    })

    // Open review with state 99 (not eligible unpaid evidence): Mark as unpaid disabled even if call ID typed.
    expect(evaluateSepResolutionControls({
      can_resolve: true,
      legacy: false,
      is_open_review: true,
      can_recheck: true,
      can_approve: false,
      can_mark_unpaid: false,
      eligible_evidence_call_id: null,
    }, "call_99", "Operator typed text", false)).toEqual({
      showApprove: true,
      recheckDisabled: false,
      approveDisabled: true,
      markUnpaidDisabled: true,
    })
  })
})
