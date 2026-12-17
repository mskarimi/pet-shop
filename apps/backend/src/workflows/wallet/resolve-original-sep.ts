import { resolveConfirmedBankTrackingCode } from "../../modules/payment-sep/jibimo-client"
import { readSepReconciliationState } from "../../modules/payment-sep/reconciliation-policy"
import { recordedSepIssuance, sepIssuanceTiming } from "../../modules/payment-sep/reconciliation-timing"
import { MathBN } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"
import {
  WALLET_RESOLUTION_PERMISSION_MESSAGE,
  type WalletTopUpResolutionPermissions,
} from "../../modules/wallet-top-up/resolution-permissions"
import { WALLET_TOP_UP_MODULE } from "../../modules/wallet-top-up"
import type WalletTopUpService from "../../modules/wallet-top-up/service"
import {
  matchSepDecisionEvidence,
  replaySepDecision,
  resolutionConflict,
  type SepResolutionInput,
} from "../../modules/payment-sep/operator-resolution"
import { checkoutAdmissions } from "../cart/admission"
import { recheckSepGateway } from "../recheck-sep-gateway"
import { resolveSepTerminalLimiter } from "../../modules/payment-sep/terminal-limiter"
import { ensureWalletTopUpDiscrepancyReview } from "./discrepancy-review"
import { reconcileWalletSepTopUp } from "./reconcile-sep-top-up"
import { recoverSettlementCredit } from "./settlement-credit"
import { withCustomerWallet, withWalletTopUpAttempt } from "./wallet-lock"

function walletNegativeForEvidence(evidence: ReturnType<typeof matchSepDecisionEvidence>) {
  if (evidence.negativeState === -3) {
    return { terminalOutcome: "canceled" as const, status: "cancelled" as const, failure_reason: "payment_cancelled" }
  }
  if (evidence.negativeState === -7) {
    return { terminalOutcome: "verify_expired" as const, status: "failed" as const, failure_reason: "payment_verify_expired" }
  }
  if (evidence.negativeState === 102) {
    return { terminalOutcome: "reversed_unpaid" as const, status: "failed" as const, failure_reason: "payment_unpaid_closed" }
  }
  if (evidence.expiredUnpaid) {
    return { terminalOutcome: "expired_unpaid" as const, status: "failed" as const, failure_reason: "payment_expired_unpaid" }
  }
  return { terminalOutcome: "unpaid" as const, status: "failed" as const, failure_reason: "payment_unpaid_closed" }
}

export async function getWalletSepResolutionEligibility(
  container: MedusaContainer,
  id: string,
  permissions: WalletTopUpResolutionPermissions,
) {
  const admissions = checkoutAdmissions(container)
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const attempt = await topUps.retrieveWalletTopUp(id)
  if (!permissions.can_recheck_and_mark_unpaid) {
    return {
      can_resolve: false,
      has_resolution_permission: false,
      has_approve_permission: false,
      legacy: false,
      is_open_review: false,
      can_recheck: false,
      can_approve: false,
      can_mark_unpaid: false,
      eligible_evidence_call_id: null,
      latest_evidence: null,
      access_message: WALLET_RESOLUTION_PERMISSION_MESSAGE,
    }
  }
  const trx = attempt.gateway_transaction_id
  const terminal = attempt.gateway_expected_terminal
  const claim = trx
    ? await admissions.findSepTransactionClaim(terminal ? "live" : "fixture", trx)
    : null
  const hasValidClaim = Boolean(trx && claim?.purpose === "wallet_top_up" && claim.attempt_id === id)
  const isOpenReview = attempt.gateway === "sep" && hasValidClaim && (
    attempt.local_recovery_held ||
    attempt.issuance_state === "review" ||
    attempt.issuance_state === "abandoned_unknown" ||
    (attempt.issuance_state === "credited" && attempt.active_unresolved)
  )
  const isClosed = attempt.issuance_state === "terminal_unpaid" ||
    (attempt.issuance_state === "credited" && !attempt.active_unresolved)
  const canRecheck = attempt.gateway === "sep" && hasValidClaim && (isOpenReview || isClosed)

  const [latest] = await topUps.listWalletTopUpGatewayCalls(
    { top_up_id: id },
    { order: { requested_at: "DESC", id: "DESC" }, take: 1 },
  )
  const amount = MathBN.convert(attempt.amount).toNumber()
  const issuedAt = trx ? (attempt.link_issued_at ?? recordedSepIssuance(attempt.gateway_evidence, trx)) : null
  let canApprove = false
  let canMarkUnpaid = false
  if (isOpenReview && trx && latest?.completed_at && latest.operation === "inquire" && latest.observation?.source === "operator") {
    try {
      const matched = matchSepDecisionEvidence(latest.observation, { trx, amount, terminal }, issuedAt)
      canApprove =
        permissions.can_approve &&
        matched.paid &&
        (attempt.issuance_state !== "credited" || Boolean(attempt.store_credit_transaction_id))
      if (
        matched.unpaid &&
        !attempt.verified_at &&
        !attempt.store_credit_transaction_id &&
        attempt.issuance_state !== "credited"
      ) {
        const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
        const [account] = await storeCredit.listStoreCreditAccounts(
          { customer_id: attempt.customer_id, currency_code: "irr" },
          { take: 1 },
        )
        const postedCredit = account && await recoverSettlementCredit(storeCredit, {
          account_id: account.id,
          customer_id: attempt.customer_id,
          currency_code: "irr",
          amount,
          reference: "wallet_top_up",
          reference_id: id,
        })
        canMarkUnpaid = !postedCredit
      }
    } catch {
      // Mismatched or ineligible observation leaves actions disabled.
    }
  }
  const eligibleEvidenceCallId = (canApprove || canMarkUnpaid) && latest ? latest.id : null
  return {
    can_resolve: attempt.gateway === "sep" && (
      attempt.local_recovery_held ||
      ["review", "terminal_unpaid", "abandoned_unknown"].includes(attempt.issuance_state ?? "") ||
      (attempt.issuance_state === "credited" && attempt.active_unresolved) ||
      isClosed
    ),
    has_resolution_permission: true,
    has_approve_permission: permissions.can_approve,
    legacy: !attempt.link_issued_at || attempt.failure_reason === "legacy_issuance_review",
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
    access_message: null,
  }
}

export async function resolveOriginalWalletSep(
  container: MedusaContainer, id: string, actor: string, input: SepResolutionInput,
) {
  const admissions = checkoutAdmissions(container)
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const decision = await withWalletTopUpAttempt(container, id, async () => {
    const now = new Date()
    const attempt = await topUps.retrieveWalletTopUp(id)
    if (attempt.gateway !== "sep" || attempt.currency_code !== "irr") resolutionConflict()
    const prior = attempt.original_resolution
    const closure = prior?.credited_hold_closure
    if (prior && input.action !== "recheck") {
      if (closure && typeof closure === "object" && "decision_id" in closure && closure.decision_id === input.decision_id) {
        return replaySepDecision(closure as Record<string, unknown>, input, actor)
      }
      if (prior.decision_id === input.decision_id || attempt.issuance_state !== "credited" || !attempt.active_unresolved) {
        return replaySepDecision(prior, input, actor)
      }
    }
    const trx = attempt.gateway_transaction_id
    if (!trx) resolutionConflict()
    const terminal = attempt.gateway_expected_terminal
    const claim = await admissions.findSepTransactionClaim(terminal ? "live" : "fixture", trx)
    if (claim?.purpose !== "wallet_top_up" || claim.attempt_id !== id) resolutionConflict()
    const amount = MathBN.convert(attempt.amount).toNumber()
    const issuedAt = attempt.link_issued_at ?? recordedSepIssuance(attempt.gateway_evidence, trx)
    const [latest] = await topUps.listWalletTopUpGatewayCalls(
      { top_up_id: id }, { order: { requested_at: "DESC", id: "DESC" }, take: 1 },
    )
    const review = attempt.local_recovery_held || attempt.issuance_state === "review" || attempt.issuance_state === "abandoned_unknown" ||
      (attempt.issuance_state === "credited" && attempt.active_unresolved)
    const isClosed = attempt.issuance_state === "terminal_unpaid" ||
      (attempt.issuance_state === "credited" && !attempt.active_unresolved)
    if (input.action === "recheck") {
      if (!review && !isClosed) resolutionConflict()
      const backoff = Number(latest?.observation?.retry_after_ms ?? 0)
      if (latest && now.getTime() < latest.requested_at.getTime() + Math.max(15_000, backoff)) resolutionConflict()
      const call = await topUps.startGatewayCall({ top_up_id: id, operation: "inquire", requested_at: now })
      const dispatchedAt = new Date()
      const evidence = await recheckSepGateway(
        admissions,
        { id, trx, amount, terminal },
        "wallet_top_up",
        dispatchedAt,
        terminal ? resolveSepTerminalLimiter(container) : undefined,
      )
      const matches = evidence.trx === trx && evidence.amount === amount &&
        (evidence.terminal === null || evidence.terminal === terminal)
      const latePaid = attempt.issuance_state === "terminal_unpaid" && matches && evidence.status === 1 &&
        (evidence.state === 100 || evidence.state === 101)
      const creditedReversal = attempt.issuance_state === "credited" && matches &&
        [-3, -7, 102].includes(Number(evidence.state))
      const conflictObserved = latePaid || creditedReversal
      await topUps.finishGatewayCall(
        call.id,
        { ...evidence, source: "operator", actor_id: actor, dispatched_at: dispatchedAt.toISOString() },
        new Date(),
        latePaid
          ? { failure_reason: "late_payment_requires_reconciliation" }
          : creditedReversal
            ? { failure_reason: "reversal_conflict_requires_reconciliation" }
            : {},
        conflictObserved,
      )
      if (creditedReversal) {
        await ensureWalletTopUpDiscrepancyReview(topUps, attempt, {
          discrepancy_key: `operator_recheck_reversal_${evidence.state}:${trx}`,
          source: "operator_recheck",
          summary: "Operator recheck observed reversal/cancellation on an already credited top-up.",
          evidence: { trx, amount, state: evidence.state, call_id: call.id },
        })
      }
      if (!attempt.link_issued_at && issuedAt && issuedAt <= dispatchedAt) {
        const { link_issued_at, link_expires_at } = sepIssuanceTiming(issuedAt)
        await topUps.updateWalletTopUps({ id, link_issued_at, link_expires_at })
      }
      return { recheck: { evidence_call_id: call.id, outcome: evidence.outcome ?? null, state: evidence.state ?? null } }
    }

    if (!review || !attempt.active_unresolved || !latest?.completed_at || latest.id !== input.evidence_call_id ||
      latest.operation !== "inquire" || latest.observation?.source !== "operator") resolutionConflict()
    const evidence = matchSepDecisionEvidence(latest.observation, { trx, amount, terminal }, issuedAt)
    const recState = readSepReconciliationState(attempt.reconciliation_state)
    const record = {
      ...input, actor_id: actor, attempt_id: id, decided_at: now.toISOString(), trx,
      amount, currency_code: "irr", terminal, expired_unpaid: evidence.expiredUnpaid,
    }
    if (input.action === "reject") {
      if (!evidence.unpaid || attempt.verified_at || attempt.store_credit_transaction_id ||
        attempt.issuance_state === "credited") resolutionConflict()
      const mapped = walletNegativeForEvidence(evidence)
      await withCustomerWallet(container, attempt.customer_id, "irr", async () => {
        const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
        const [account] = await storeCredit.listStoreCreditAccounts({ customer_id: attempt.customer_id, currency_code: "irr" }, { take: 1 })
        if (account && await recoverSettlementCredit(storeCredit, {
          account_id: account.id, customer_id: attempt.customer_id, currency_code: "irr", amount,
          reference: "wallet_top_up", reference_id: id,
        })) resolutionConflict()
        await topUps.updateWalletTopUps({
          id,
          original_resolution: record,
          active_unresolved: false,
          status: mapped.status,
          issuance_state: "terminal_unpaid",
          next_check_at: null,
          link_closed_at: now,
          failure_reason: mapped.failure_reason,
          reconciliation_state: {
            ...recState,
            pending_slot: null,
            active_slot: null,
            terminal_outcome: mapped.terminalOutcome,
            provider_state_code: evidence.negativeState ?? (typeof evidence.observation.state === "number" ? evidence.observation.state : null),
          },
        })
      })
      return record
    }

    if (!evidence.paid) resolutionConflict()
    const closed = evidence.observation.original_request_closed === true || evidence.paid
    if (attempt.issuance_state === "credited") {
      if (!closed || !attempt.store_credit_transaction_id) resolutionConflict()
      await withCustomerWallet(container, attempt.customer_id, "irr", async () => {
        await topUps.updateWalletTopUps({
          id,
          original_resolution: prior ? { ...prior, credited_hold_closure: record } : record,
          active_unresolved: false,
          next_check_at: null,
          link_closed_at: now,
          bank_tracking_code: resolveConfirmedBankTrackingCode(attempt.bank_tracking_code, evidence.observation.bank_tracking_code),
          reconciliation_state: {
            ...recState,
            pending_slot: null,
            active_slot: null,
            terminal_outcome: "paid",
            provider_state_code: typeof evidence.observation.state === "number" ? evidence.observation.state : null,
          },
        })
      })
      return record
    }
    await topUps.updateWalletTopUps({
      id,
      original_resolution: record,
      issuance_state: "verified",
      status: "processing",
      next_check_at: now,
      verified_at: latest.completed_at,
      verified_amount: amount,
      local_recovery_held: false,
      local_retry_count: 0,
      gateway_terminal_code: typeof evidence.observation.terminal === "string" ? evidence.observation.terminal : null,
      bank_tracking_code: resolveConfirmedBankTrackingCode(attempt.bank_tracking_code, evidence.observation.bank_tracking_code),
      reconciliation_state: {
        ...recState,
        pending_slot: null,
        active_slot: null,
        terminal_outcome: "paid",
        provider_state_code: typeof evidence.observation.state === "number" ? evidence.observation.state : null,
      },
      ...(closed ? { link_closed_at: now } : {}),
    })
    return record
  })
  if (input.action === "approve") {
    const current = await topUps.retrieveWalletTopUp(id)
    if (current.issuance_state === "verified") {
      await reconcileWalletSepTopUp(container, id, new Date(), { inquire: async () => null, verify: async () => null })
    }
  }
  return decision
}
