export type SepResolutionGrantState = {
  can_resolve: boolean
  has_resolution_permission?: boolean
  has_approve_permission?: boolean
  access_message?: string | null
  legacy: boolean
  is_open_review?: boolean
  can_recheck?: boolean
  can_approve?: boolean
  can_mark_unpaid?: boolean
  eligible_evidence_call_id?: string | null
  ownership_review_required?: boolean
  can_recover_ownership?: boolean
}

export function evaluateSepResolutionControls(
  grant: SepResolutionGrantState,
  evidenceId: string,
  reason: string,
  pending: boolean,
) {
  const trimmedEvidence = evidenceId.trim()
  const hasReason = Boolean(reason.trim())
  const eligibleId = grant.eligible_evidence_call_id?.trim() || null
  const matchesEligible = Boolean(eligibleId && trimmedEvidence === eligibleId)
  const openReview = Boolean(grant.is_open_review)
  const showApprove = grant.has_approve_permission !== false
  return {
    showApprove,
    recheckDisabled: pending || grant.can_recheck === false,
    approveDisabled: pending || !showApprove || !openReview || !grant.can_approve || !matchesEligible || !hasReason,
    markUnpaidDisabled: pending || !openReview || !grant.can_mark_unpaid || !matchesEligible || !hasReason,
  }
}
