import { claimSepPayableLink } from "../claim-sep-payable-link"
import { resolveConfirmedBankTrackingCode, validateSepPayableLink } from "../../modules/payment-sep/jibimo-client"
import { readSepReconciliationState } from "../../modules/payment-sep/reconciliation-policy"
import { recordedSepIssuance, sepIssuanceTiming } from "../../modules/payment-sep/reconciliation-timing"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN, Modules } from "@medusajs/framework/utils"
import { recordSepGatewayEvidence } from "../../modules/payment-sep/gateway-evidence"
import {
  matchSepDecisionEvidence,
  replaySepDecision,
  resolutionConflict,
  type SepCheckoutResolutionInput,
} from "../../modules/payment-sep/operator-resolution"
import { recheckSepGateway } from "../recheck-sep-gateway"
import { resolveSepTerminalLimiter } from "../../modules/payment-sep/terminal-limiter"
import { checkoutAdmissions, withCartAdmission } from "./admission"
import { reconcileSepPayment } from "./reconcile-sep"
import { withSepAttempt } from "./start-fixture-sep"
import { createTwoCheckFollowUpState } from "../order/sep-follow-up-state"

function terminalOutcomeForEvidence(evidence: ReturnType<typeof matchSepDecisionEvidence>) {
  if (evidence.negativeState === -3) return "canceled" as const
  if (evidence.negativeState === -7) return "verify_expired" as const
  if (evidence.negativeState === 102) return "reversed_unpaid" as const
  if (evidence.expiredUnpaid) return "expired_unpaid" as const
  return "unpaid" as const
}

export async function getCheckoutSepResolutionEligibility(
  container: MedusaContainer,
  id: string,
  hasGrant: boolean,
) {
  const admissions = checkoutAdmissions(container)
  const attempt = await admissions.retrieveCheckoutAdmission(id)
  if (!hasGrant) {
    return {
      can_resolve: false,
      legacy: false,
      is_open_review: false,
      can_recheck: false,
      can_approve: false,
      can_mark_unpaid: false,
      eligible_evidence_call_id: null,
      latest_evidence: null,
      ownership_review_required: false,
      can_recover_ownership: false,
    }
  }
  const recState = readSepReconciliationState(attempt.reconciliation_state)
  const trx = attempt.gateway_transaction_id
  const terminal = attempt.gateway_expected_terminal
  const claim = trx
    ? await admissions.findSepTransactionClaim(terminal ? "live" : "fixture", trx)
    : null
  const hasValidClaim = Boolean(trx && claim?.purpose === "checkout" && claim.attempt_id === id)
  const heldForReview = attempt.active &&
    (attempt.status === "review" || (attempt.status === "verified" && attempt.local_recovery_held))
  const isOpenReview = heldForReview && hasValidClaim && !recState.ownership_review_required
  const canRecheck = attempt.method === "sep" && hasValidClaim &&
    (heldForReview || attempt.status === "released")
  const [latest] = await admissions.listSepGatewayCalls(
    { attempt_id: id },
    { order: { requested_at: "DESC", id: "DESC" }, take: 1 },
  )
  const amount = MathBN.convert(attempt.amount ?? 0).toNumber()
  const issuedAt = trx ? (attempt.link_issued_at ?? recordedSepIssuance(attempt.gateway_evidence, trx)) : null
  let canApprove = false
  let canMarkUnpaid = false
  if (isOpenReview && trx && latest?.completed_at && latest.operation === "inquire" && latest.observation?.source === "operator") {
    try {
      const matched = matchSepDecisionEvidence(latest.observation, { trx, amount, terminal }, issuedAt)
      canApprove = matched.paid && !attempt.wallet_credit_transaction_id
      if (matched.unpaid && !attempt.verified_at && !attempt.order_id && !attempt.payment_id && !attempt.wallet_credit_transaction_id) {
        const { data: orders } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order_cart",
          fields: ["order_id"],
          filters: { cart_id: attempt.cart_id },
        })
        const collection = attempt.payment_collection_id
          ? await container.resolve(Modules.PAYMENT).retrievePaymentCollection(attempt.payment_collection_id, { relations: ["payments"] })
          : null
        canMarkUnpaid = !orders.length && !collection?.payments?.length
      }
    } catch {
      // Mismatched or ineligible observation leaves actions disabled.
    }
  }
  const eligibleEvidenceCallId = (canApprove || canMarkUnpaid) && latest ? latest.id : null
  const ownershipReviewRequired = Boolean(
    attempt.active &&
    attempt.status === "review" &&
    (recState.ownership_review_required || (Boolean(trx) && !hasValidClaim)),
  )
  return {
    can_resolve: attempt.method === "sep" && (["review", "released"].includes(attempt.status) || attempt.local_recovery_held),
    legacy: !attempt.link_issued_at,
    is_open_review: isOpenReview,
    can_recheck: canRecheck,
    can_approve: canApprove,
    can_mark_unpaid: canMarkUnpaid,
    eligible_evidence_call_id: eligibleEvidenceCallId,
    latest_evidence: latest
      ? {
          call_id: latest.id,
          operation: latest.operation,
          completed_at: latest.completed_at?.toISOString() ?? null,
          outcome: typeof latest.observation?.outcome === "string" ? latest.observation.outcome : null,
          state: typeof latest.observation?.state === "number" ? latest.observation.state : null,
          source: typeof latest.observation?.source === "string" ? latest.observation.source : null,
        }
      : null,
    ownership_review_required: ownershipReviewRequired,
    can_recover_ownership: ownershipReviewRequired && Boolean(trx && attempt.gateway_link),
  }
}

export async function resolveOriginalCheckoutSep(
  container: MedusaContainer, id: string, actor: string, input: SepCheckoutResolutionInput,
) {
  const admissions = checkoutAdmissions(container)
  const decision = await withSepAttempt(container, id, async () => {
    const now = new Date()
    const attempt = await admissions.retrieveCheckoutAdmission(id)
    if (attempt.method !== "sep" || attempt.currency_code !== "irr") resolutionConflict()
    const recState = readSepReconciliationState(attempt.reconciliation_state)

    if (input.action === "recover_ownership") {
      if (recState.ownership_recovery) {
        const saved = recState.ownership_recovery
        if (
          saved.actor_id !== actor ||
          saved.decision_id !== input.decision_id ||
          saved.trx !== input.trx ||
          saved.reason !== input.reason
        ) {
          resolutionConflict()
        }
        return saved
      }
      if (!attempt.active || attempt.status !== "review") resolutionConflict()
      if (!attempt.gateway_transaction_id || attempt.gateway_transaction_id !== input.trx || !attempt.gateway_link) {
        resolutionConflict()
      }
      const namespace = attempt.gateway_expected_terminal ? "live" : "fixture"
      let canonicalProvidedLink: string
      try {
        canonicalProvidedLink = namespace === "live"
          ? validateSepPayableLink(input.payable_link).href
          : input.payable_link
      } catch {
        resolutionConflict()
      }
      if (canonicalProvidedLink !== attempt.gateway_link) resolutionConflict()
      const issuedAt = attempt.link_issued_at ?? (namespace === "live" ? recordedSepIssuance(attempt.gateway_evidence, input.trx) : null)
      if (namespace === "live" && !issuedAt) resolutionConflict()

      await claimSepPayableLink(container, {
        namespace,
        gateway_transaction_id: input.trx,
        payable_link: canonicalProvidedLink,
        purpose: "checkout",
        attempt_id: id,
      })

      const recoveryRecord = {
        action: "recover_ownership",
        decision_id: input.decision_id,
        actor_id: actor,
        attempt_id: id,
        trx: input.trx,
        reason: input.reason,
        recovered_at: now.toISOString(),
      }
      const timing = !attempt.link_issued_at && issuedAt && issuedAt <= now ? sepIssuanceTiming(issuedAt) : null
      await admissions.updateCheckoutAdmissions({
        id,
        status: "review",
        next_check_at: null,
        ...(timing ? { link_issued_at: timing.link_issued_at, link_expires_at: timing.link_expires_at } : {}),
        reconciliation_state: {
          ...recState,
          pending_slot: null,
          active_slot: null,
          ownership_review_required: false,
          ownership_recovered_at: now.toISOString(),
          ownership_recovery: recoveryRecord,
        },
      })
      return recoveryRecord
    }

    if (attempt.original_resolution && input.action !== "recheck") {
      return replaySepDecision(attempt.original_resolution, input, actor)
    }
    if (!attempt.gateway_transaction_id) resolutionConflict()
    const terminal = attempt.gateway_expected_terminal
    const trx = attempt.gateway_transaction_id
    const claim = await admissions.findSepTransactionClaim(terminal ? "live" : "fixture", trx)
    if (claim?.purpose !== "checkout" || claim.attempt_id !== id) resolutionConflict()

    const amount = MathBN.convert(attempt.amount ?? 0).toNumber()
    const issuedAt = attempt.link_issued_at ?? recordedSepIssuance(attempt.gateway_evidence, trx)
    const [latest] = await admissions.listSepGatewayCalls(
      { attempt_id: id }, { order: { requested_at: "DESC", id: "DESC" }, take: 1 },
    )
    const heldForReview = attempt.status === "review" || (attempt.status === "verified" && attempt.local_recovery_held)
    if (input.action === "recheck") {
      if (!heldForReview && attempt.status !== "released") resolutionConflict()
      const backoff = Number(latest?.observation?.retry_after_ms ?? 0)
      if (latest && now.getTime() < latest.requested_at.getTime() + Math.max(15_000, backoff)) resolutionConflict()
      const call = await admissions.startSepGatewayCall({ attempt_id: id, operation: "inquire", requested_at: now })
      const dispatchedAt = new Date()
      const evidence = await recheckSepGateway(
        admissions,
        { id, trx, amount, terminal },
        "checkout",
        dispatchedAt,
        terminal ? resolveSepTerminalLimiter(container) : undefined,
      )
      const matches = evidence.trx === trx && evidence.amount === amount &&
        (evidence.terminal === null || evidence.terminal === terminal)
      const latePaid = attempt.status === "released" && matches && evidence.status === 1 &&
        (evidence.state === 100 || evidence.state === 101)
      const hasExistingFinancial = Boolean(
        attempt.verified_at || attempt.order_id || attempt.payment_id || attempt.wallet_credit_transaction_id,
      )
      const reversalConflict = hasExistingFinancial && matches &&
        [-3, -7, 102].includes(Number(evidence.state))
      const conflictObserved = latePaid || reversalConflict
      await admissions.finishSepGatewayCall(
        call.id,
        { ...evidence, source: "operator", actor_id: actor, dispatched_at: dispatchedAt.toISOString() },
        new Date(),
        conflictObserved ? { gateway_disputed_at: new Date() } : {},
        conflictObserved,
      )
      if (!attempt.link_issued_at && issuedAt && issuedAt <= dispatchedAt) {
        const { link_issued_at, link_expires_at } = sepIssuanceTiming(issuedAt)
        await admissions.updateCheckoutAdmissions({ id, link_issued_at, link_expires_at })
      }
      return { recheck: { evidence_call_id: call.id, outcome: evidence.outcome ?? null, state: evidence.state ?? null } }
    }

    if (!heldForReview || !attempt.active || attempt.wallet_credit_transaction_id ||
      recState.ownership_review_required ||
      !latest?.completed_at || latest.id !== input.evidence_call_id ||
      latest.operation !== "inquire" || latest.observation?.source !== "operator") resolutionConflict()
    const evidence = matchSepDecisionEvidence(latest.observation, { trx, amount, terminal }, issuedAt)
    const record = {
      ...input, actor_id: actor, attempt_id: id, decided_at: now.toISOString(), trx,
      amount, currency_code: "irr", terminal, expired_unpaid: evidence.expiredUnpaid,
    }
    if (input.action === "reject") {
      if (!evidence.unpaid || attempt.verified_at || attempt.order_id || attempt.payment_id) resolutionConflict()
      const terminalOutcome = terminalOutcomeForEvidence(evidence)
      await withCartAdmission(container, attempt.cart_id, async () => {
        const { data: orders } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order_cart", fields: ["order_id"], filters: { cart_id: attempt.cart_id },
        })
        const collection = attempt.payment_collection_id
          ? await container.resolve(Modules.PAYMENT).retrievePaymentCollection(attempt.payment_collection_id, { relations: ["payments"] })
          : null
        if (orders.length || collection?.payments?.length) resolutionConflict()
        await admissions.updateCheckoutAdmissions({
          id, original_resolution: record, active: false, status: "released", next_check_at: null,
          gateway_evidence: recordSepGatewayEvidence(attempt.gateway_evidence, evidence.observation),
          reconciliation_state: {
            ...recState,
            pending_slot: null,
            active_slot: null,
            terminal_outcome: terminalOutcome,
            provider_state_code: evidence.negativeState ?? (typeof evidence.observation.state === "number" ? evidence.observation.state : null),
          },
        })
      })
      return record
    }

    if (!evidence.paid) resolutionConflict()
    const shouldInitTwoCheck = !attempt.verified_at || !attempt.follow_up_due_at
    const verifiedAt = attempt.verified_at ?? latest.completed_at
    const initialSchedule = shouldInitTwoCheck ? createTwoCheckFollowUpState(verifiedAt) : null
    await admissions.updateCheckoutAdmissions({
      id, original_resolution: record, status: "verified", next_check_at: now,
      verified_at: verifiedAt, verified_amount: amount, confirmation_call_id: latest.id,
      gateway_terminal_code: typeof evidence.observation.terminal === "string" ? evidence.observation.terminal : null,
      bank_tracking_code: resolveConfirmedBankTrackingCode(attempt.bank_tracking_code, evidence.observation.bank_tracking_code),
      gateway_evidence: recordSepGatewayEvidence(attempt.gateway_evidence, evidence.observation),
      reconciliation_state: {
        ...recState,
        pending_slot: null,
        active_slot: null,
        terminal_outcome: "paid",
        provider_state_code: typeof evidence.observation.state === "number" ? evidence.observation.state : null,
      },
      gateway_disputed_at: null, local_recovery_held: false, local_retry_count: 0,
      ...(initialSchedule
        ? {
            follow_up_due_at: new Date(initialSchedule.checkpoints[0].due_at),
            follow_up_control: initialSchedule,
          }
        : {}),
    })
    return record
  })
  if (input.action === "approve") {
    await reconcileSepPayment(container, id, new Date(), { inquire: async () => null, verify: async () => null })
  }
  return decision
}
