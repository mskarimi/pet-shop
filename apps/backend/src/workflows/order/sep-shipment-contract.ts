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

export type SepShipmentReadiness = {
  sep: boolean
  eligible: boolean
  reason: ShipmentHold | null
  basis: "inquiry" | "manual_approval" | null
  follow_up_due_at: string | null
  next_check_at: string | null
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
