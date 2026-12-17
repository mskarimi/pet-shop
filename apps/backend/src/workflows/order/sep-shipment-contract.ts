export type ShipmentHold =
  | "follow_up_not_due"
  | "inquiry_pending"
  | "inquiry_unavailable"
  | "inquiry_insufficient"
  | "review"
  | "missing_evidence"
  | "settlement"
  | "canceled"
  | "no_dispatchable_items"

export type SepFollowUpSchedule = "legacy_24h" | "two_check_30_60"

export type SepFollowUpCheckpointSummary = {
  cycle: number
  index: 1 | 2
  id: string
  due_at: string
  dispatched_at: string | null
  completed_at: string | null
  outcome: "success" | "failed" | null
  result: string | null
  call_id: string | null
}

export type SepShipmentReadiness = {
  sep: boolean
  eligible: boolean
  reason: ShipmentHold | null
  hold_message: string | null
  schedule: SepFollowUpSchedule | null
  payment_outcome: "paid" | "unpaid" | null
  basis: "inquiry" | "manual_approval" | null
  follow_up_due_at: string | null
  next_check_at: string | null
  follow_up_cycle: number | null
  follow_up_checkpoints: SepFollowUpCheckpointSummary[] | null
  latest_inquiry: {
    observed_at: string | null
    state: number | null
    http_status: number | null
    outcome: string | null
  } | null
  attempt_id: string | null
  operator_evidence: Record<string, unknown> | null
  manual_shipment_approval: Record<string, unknown> | null
  financial_review: Record<string, unknown> | null
  approval_payment: { trx: string; amount: number; terminal_code: string | null } | null
  actions: { annotate_terminal: boolean; retry_inquiry: boolean; approve_shipment: boolean }
}

export type SepShipmentWorklist = { order_ids: string[]; next_cursor: string | null }
