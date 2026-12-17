import { claimSepPayableLink } from "../claim-sep-payable-link"
import {
  canCallbackPromoteSepSlot,
  claimSepSlot,
  classifySepHttp424,
  finalizeSepSlot,
  readSepReconciliationState,
  type SepReconciliationState,
  type SepTerminalOutcome,
} from "../../modules/payment-sep/reconciliation-policy"
import {
  SEP_INQUIRY_RECOVERY_MS,
  SEP_INQUIRY_SLOT_LIMIT,
  SEP_VERIFY_WINDOW_MS,
  isExpiredUnpaidInquiry,
  recordedSepIssuance,
  sepIssuanceTiming,
  sepVerifyDeadline,
} from "../../modules/payment-sep/reconciliation-timing"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN, Modules } from "@medusajs/framework/utils"
import type { GatewayEvidence } from "../../modules/payment-sep/jibimo-client"
import { resolveConfirmedBankTrackingCode, SepGatewayError } from "../../modules/payment-sep/jibimo-client"
import { SepTerminalDeferredError, SepVerifyWindowElapsedError } from "../../modules/payment-sep/terminal-limiter"
import { checkoutAdmissions, withCartAdmission } from "./admission"
import { completeVerifiedSepWorkflow } from "./complete-verified-sep"
import { bindSepSession, withSepAttempt } from "./start-fixture-sep"
import { createTwoCheckFollowUpState } from "../order/sep-follow-up-state"

export const SEP_RETRY_LIMIT = SEP_INQUIRY_SLOT_LIMIT
const localRetryLimit = 5
const retryMs = 60_000
type Attempt = Awaited<ReturnType<ReturnType<typeof checkoutAdmissions>["retrieveCheckoutAdmission"]>>
type Observation = GatewayEvidence & {
  paid_at?: Date | null
  original_request_closed?: boolean
  no_outstanding_payment?: boolean
}

export type SepReconciliationAdapter = {
  inquire: (attempt: Attempt) => Promise<Observation | null>
  verify: (trx: string, requestedAt: Date, verifyBefore?: Date) => Promise<Observation | null>
  link?: (trx: string) => string
}

async function hasCheckoutFinancialEffect(container: MedusaContainer, attempt: Attempt) {
  if (
    attempt.verified_at ||
    attempt.order_id ||
    attempt.payment_id ||
    attempt.wallet_credit_transaction_id
  ) {
    return true
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "order_cart",
    fields: ["order_id"],
    filters: { cart_id: attempt.cart_id },
  })
  if (orders.length > 0) return true
  if (attempt.payment_collection_id) {
    const collection = await container.resolve(Modules.PAYMENT).retrievePaymentCollection(
      attempt.payment_collection_id,
      { relations: ["payments", "payments.captures"] },
    )
    if (collection?.payments?.length) return true
  }
  return false
}

/**
 * Transitions unresolved legacy checkout attempts without a valid ownership claim
 * into ownership review before ordinary reconciliation can select them.
 */
export async function transitionLegacyCheckoutOwnership(container: MedusaContainer, now = new Date()) {
  const admissions = checkoutAdmissions(container)
  let after: string | undefined
  while (true) {
    const candidates = await admissions.listCheckoutAdmissions(
      {
        method: "sep",
        status: "reserved",
        active: true,
        gateway_transaction_id: { $ne: null },
        ...(after ? { id: { $gt: after } } : {}),
      },
      { take: 50, order: { id: "ASC" } },
    )
    if (!candidates.length) break
    for (const candidate of candidates) {
      await withSepAttempt(container, candidate.id, async () => {
        const attempt = await admissions.retrieveCheckoutAdmission(candidate.id)
        if (attempt.method !== "sep" || !attempt.active || attempt.status !== "reserved") return
        const trx = attempt.gateway_transaction_id
        if (!trx) return
        const namespace = attempt.gateway_expected_terminal ? "live" : "fixture"
        const claim = await admissions.findSepTransactionClaim(namespace, trx)
        const ownsTransaction = claim?.purpose === "checkout" && claim.attempt_id === attempt.id
        if (ownsTransaction) return

        const prevState = readSepReconciliationState(attempt.reconciliation_state)
        const issuedAt = !attempt.link_issued_at ? recordedSepIssuance(attempt.gateway_evidence, trx) : null
        const timing = issuedAt && issuedAt <= now ? sepIssuanceTiming(issuedAt) : null
        await admissions.updateCheckoutAdmissions({
          id: attempt.id,
          status: "review",
          next_check_at: null,
          ...(timing ? { link_issued_at: timing.link_issued_at, link_expires_at: timing.link_expires_at } : {}),
          reconciliation_state: {
            ...prevState,
            pending_slot: null,
            active_slot: null,
            ownership_review_required: true,
          },
        })
      })
    }
    if (candidates.length < 50) break
    after = candidates[candidates.length - 1].id
  }
}

export async function signalSep(container: MedusaContainer, trx: string, fixture: boolean, now = new Date()) {
  const admissions = checkoutAdmissions(container)
  const claim = await admissions.findSepTransactionClaim(fixture ? "fixture" : "live", trx)
  if (!claim || claim.purpose !== "checkout") return null
  const [match] = await admissions.listCheckoutAdmissions(
    { id: claim.attempt_id, method: "sep", gateway_transaction_id: trx },
    { take: 1 },
  )
  if (!match || fixture !== !match.gateway_expected_terminal) return null

  return withSepAttempt(container, match.id, async () => {
    const attempt = await admissions.retrieveCheckoutAdmission(match.id)
    const state = readSepReconciliationState(attempt.reconciliation_state)
    const eligibleState = attempt.active && attempt.status === "reserved" && !attempt.gateway_disputed_at &&
      (fixture || Boolean(attempt.link_issued_at))
    const dispatch = eligibleState && canCallbackPromoteSepSlot({
      callbackReceivedAt: attempt.callback_received_at,
      inFlight: Boolean(attempt.inquiry_slot_started_at || state.active_slot),
      inquirySlotsCompleted: attempt.inquiry_slots_completed,
      state,
      now,
    })
    if (!attempt.callback_received_at) {
      await admissions.updateCheckoutAdmissions({
        id: attempt.id,
        callback_received_at: now,
        ...(dispatch ? { next_check_at: now } : {}),
      })
    }
    return { id: attempt.id, dispatch }
  })
}

export async function reconcileSepPayment(
  container: MedusaContainer, id: string, now: Date, adapter: SepReconciliationAdapter, wallClock?: () => Date,
) {
  const enteredAt = performance.now()
  const clock = wallClock ?? (() => new Date(now.getTime() + Math.floor(performance.now() - enteredAt)))
  const admissions = checkoutAdmissions(container)
  const next = new Date(now.getTime() + retryMs)
  const resume = await withSepAttempt(container, id, async () => {
    const attempt = await admissions.retrieveCheckoutAdmission(id)
    const prevState = readSepReconciliationState(attempt.reconciliation_state)

    if (attempt.status === "reserved" && attempt.active && attempt.gateway_expected_terminal && !attempt.link_issued_at &&
      (attempt.gateway_request_started_at || attempt.gateway_transaction_id)) {
      const trx = attempt.gateway_transaction_id
      const claim = trx ? await admissions.findSepTransactionClaim("live", trx) : null
      const ownsTransaction = claim?.purpose === "checkout" && claim.attempt_id === id
      const issuedAt = trx ? recordedSepIssuance(attempt.gateway_evidence, trx) : null
      const timing = issuedAt && issuedAt <= now ? sepIssuanceTiming(issuedAt) : null
      if (trx && attempt.gateway_link && ownsTransaction && timing) {
        await admissions.updateCheckoutAdmissions({
          id, ...timing, next_check_at: attempt.callback_received_at ? now : timing.next_check_at,
        })
        return false
      }
      await admissions.updateCheckoutAdmissions({
        id,
        status: "review",
        next_check_at: null,
        ...(timing ? { link_issued_at: timing.link_issued_at, link_expires_at: timing.link_expires_at } : {}),
        reconciliation_state: {
          ...prevState,
          pending_slot: null,
          active_slot: null,
          ...(!ownsTransaction && trx ? { ownership_review_required: true } : {}),
        },
      })
      return false
    }

    if (attempt.method !== "sep" || !attempt.active || attempt.gateway_disputed_at ||
      !attempt.next_check_at || attempt.next_check_at > now) return false
    if (attempt.status === "verified") return !attempt.local_recovery_held
    if (attempt.status !== "reserved") return false
    if (prevState.ownership_review_required) {
      await admissions.updateCheckoutAdmissions({ id, status: "review", next_check_at: null })
      return false
    }
    if (!attempt.gateway_transaction_id && !adapter.link) {
      if (attempt.gateway_request_started_at) {
        await admissions.updateCheckoutAdmissions({ id, status: "review", next_check_at: null })
      }
      return false
    }
    if (!attempt.gateway_transaction_id && !attempt.gateway_request_started_at) return false
    if (attempt.currency_code !== "irr") return false

    const namespace = attempt.gateway_expected_terminal ? "live" : "fixture"
    const claim = attempt.gateway_transaction_id
      ? await admissions.findSepTransactionClaim(namespace, attempt.gateway_transaction_id)
      : null
    const ownsTransaction = claim?.purpose === "checkout" && claim.attempt_id === id
    if (attempt.gateway_transaction_id && !ownsTransaction) {
      await admissions.updateCheckoutAdmissions({
        id,
        status: "review",
        next_check_at: null,
        reconciliation_state: { ...prevState, pending_slot: null, active_slot: null, ownership_review_required: true },
      })
      return false
    }

    const reviewPatch = (state: SepReconciliationState, disputedAt?: Date) => ({
      status: "review" as const,
      next_check_at: null,
      inquiry_slot_started_at: null,
      inquiry_slot_reclaimed: false,
      reconciliation_state: state,
      ...(disputedAt ? { gateway_disputed_at: disputedAt } : {}),
    })

    for (const abandoned of await admissions.listSepGatewayCalls({ attempt_id: id, completed_at: null })) {
      await admissions.finishSepGatewayCall(abandoned.id, { outcome: "abandoned" }, now, {}, false)
    }

    const slotClaim = claimSepSlot({
      inquirySlotsCompleted: attempt.inquiry_slots_completed,
      inquirySlotStartedAt: attempt.inquiry_slot_started_at,
      inquirySlotReclaimed: attempt.inquiry_slot_reclaimed,
      state: prevState,
      now,
    })
    if (slotClaim.action === "review") {
      await admissions.updateCheckoutAdmissions({
        id,
        ...reviewPatch({ ...prevState, active_slot: null, pending_slot: null }),
      })
      return false
    }

    const expectedAmount = MathBN.convert(attempt.amount ?? 0).toNumber()
    const slotInfo = {
      slot_id: slotClaim.slot_id,
      kind: slotClaim.kind,
      started_at: slotClaim.startedAt,
      reclaimed: slotClaim.reclaimed,
    }
    let currentState = slotClaim.nextState

    const applyFinalizedPatch = (
      finalized: ReturnType<typeof finalizeSepSlot>,
      extra: {
        canRelease?: boolean
        observedAt?: Date
        evidence?: Omit<Observation, "paid_at">
        disputedAt?: Date
        unpaidPollObserved?: boolean
      } = {},
    ) => {
      const slotMeta = {
        inquiry_slots_completed: finalized.inquirySlotsCompleted,
        inquiry_slot_started_at: null,
        inquiry_slot_reclaimed: false,
        reconciliation_state: finalized.state,
      }
      if (finalized.disposition === "paid" && extra.evidence && extra.observedAt) {
        const verifiedAt = attempt.verified_at ?? extra.observedAt
        const initialSchedule = !attempt.verified_at
          ? createTwoCheckFollowUpState(verifiedAt)
          : null
        return {
          ...slotMeta,
          status: "verified" as const,
          verified_at: verifiedAt,
          verified_amount: extra.evidence.amount,
          gateway_terminal_code: extra.evidence.terminal,
          bank_tracking_code: resolveConfirmedBankTrackingCode(attempt.bank_tracking_code, extra.evidence.bank_tracking_code),
          ...(initialSchedule
            ? {
                follow_up_due_at: new Date(initialSchedule.checkpoints[0].due_at),
                follow_up_control: initialSchedule,
              }
            : {}),
          next_check_at: extra.observedAt,
          confirms_payment: true,
        }
      }
      if (finalized.disposition === "unpaid") {
        if (extra.canRelease) {
          return {
            ...slotMeta,
            status: "released" as const,
            active: false,
            next_check_at: null,
          }
        }
        return {
          ...slotMeta,
          status: "review" as const,
          next_check_at: null,
          ...(extra.disputedAt ? { gateway_disputed_at: extra.disputedAt } : {}),
        }
      }
      if (finalized.disposition === "review") {
        return {
          ...slotMeta,
          status: "review" as const,
          next_check_at: null,
          ...(extra.disputedAt ? { gateway_disputed_at: extra.disputedAt } : {}),
        }
      }
      return {
        ...slotMeta,
        next_check_at: finalized.nextCheckAt,
        ...(extra.unpaidPollObserved ? { unpaid_poll_observed: true } : {}),
      }
    }

    const verifyDeadline = sepVerifyDeadline(attempt.callback_received_at)
    const remainingBackoffMs = (at: Date) =>
      currentState.backoff_until ? Math.max(0, Date.parse(currentState.backoff_until) - at.getTime()) : 0

    async function observe(
      operation: "verify" | "inquire",
      trx?: string,
      verifyBefore?: Date,
      inquiryStatus?: number | null,
    ) {
      if (operation === "verify" && verifyBefore) {
        const preDispatchAt = clock()
        if (preDispatchAt.getTime() >= verifyBefore.getTime()) {
          const finalized = finalizeSepSlot({
            slot: slotInfo,
            inquirySlotsCompleted: attempt.inquiry_slots_completed,
            state: currentState,
            linkIssuedAt: attempt.link_issued_at,
            linkExpiresAt: attempt.link_expires_at,
            observedAt: preDispatchAt,
            retryAfterMs: remainingBackoffMs(preDispatchAt),
            result: {
              kind: "inconclusive",
              outcome: "verify_window_elapsed",
              httpStatus: 200,
              stateCode: 99,
              status: inquiryStatus ?? null,
            },
          })
          currentState = finalized.state
          await admissions.updateCheckoutAdmissions({
            id,
            ...applyFinalizedPatch(finalized),
          })
          return { verify: null, resume: false }
        }
      }

      const requestedAt = clock()
      const call = await admissions.startSepGatewayCall(
        { attempt_id: id, operation, requested_at: requestedAt },
        {
          next_check_at: new Date(requestedAt.getTime() + SEP_INQUIRY_RECOVERY_MS),
          inquiry_slot_started_at: slotInfo.started_at,
          inquiry_slot_reclaimed: slotInfo.reclaimed,
          reconciliation_state: currentState,
        },
      )
      const dispatchedAt = clock()
      const finishVerifyWindowElapsed = async (at: Date) => {
        const finalized = finalizeSepSlot({
          slot: slotInfo,
          inquirySlotsCompleted: attempt.inquiry_slots_completed,
          state: currentState,
          linkIssuedAt: attempt.link_issued_at,
          linkExpiresAt: attempt.link_expires_at,
          observedAt: at,
          retryAfterMs: remainingBackoffMs(at),
          result: {
            kind: "inconclusive",
            outcome: "verify_window_elapsed",
            httpStatus: 200,
            stateCode: 99,
            status: inquiryStatus ?? null,
          },
        })
        currentState = finalized.state
        await admissions.finishSepGatewayCall(
          call.id,
          { outcome: "verify_window_elapsed", verify_suppressed: true, slot_id: slotInfo.slot_id, slot_kind: slotInfo.kind },
          at,
          applyFinalizedPatch(finalized),
        )
        return { verify: null, resume: false }
      }
      if (verifyBefore && dispatchedAt.getTime() >= verifyBefore.getTime()) {
        return finishVerifyWindowElapsed(dispatchedAt)
      }

      let observation: Observation | null
      try {
        observation = operation === "verify" && trx
          ? await adapter.verify(trx, dispatchedAt, verifyBefore)
          : await adapter.inquire(attempt)
      } catch (error) {
        const observedAt = clock()
        if (error instanceof SepVerifyWindowElapsedError && operation === "verify") {
          return finishVerifyWindowElapsed(observedAt)
        }
        if (error instanceof SepTerminalDeferredError) {
          const deferUntil = new Date(observedAt.getTime() + Math.max(1_000, error.retryAfterMs))
          if (operation === "verify" && verifyBefore && deferUntil.getTime() >= verifyBefore.getTime()) {
            return finishVerifyWindowElapsed(observedAt)
          }
          await admissions.finishSepGatewayCall(
            call.id,
            {
              dispatched_at: dispatchedAt.toISOString(),
              outcome: "deferred",
              defer_reason: error.deferReason,
              request_not_sent: true,
              retry_after_ms: error.retryAfterMs,
              slot_id: slotInfo.slot_id,
              slot_kind: slotInfo.kind,
            },
            observedAt,
            {},
            false,
          )
          await admissions.updateCheckoutAdmissions({
            id,
            inquiry_slot_started_at: null,
            inquiry_slot_reclaimed: false,
            reconciliation_state: { ...prevState, active_slot: null },
            next_check_at: deferUntil,
          })
          return { verify: null, resume: false }
        }
        const gatewayError = error instanceof SepGatewayError ? error : null
        const http424 = gatewayError && trx
          ? classifySepHttp424(gatewayError, {
              trx,
              amount: expectedAmount,
              terminal: attempt.gateway_expected_terminal,
            })
          : gatewayError?.status === 424
            ? "conflict"
            : "none"

        if (http424 === "qualifying") {
          const finalized = finalizeSepSlot({
            slot: slotInfo,
            inquirySlotsCompleted: attempt.inquiry_slots_completed,
            state: currentState,
            linkIssuedAt: attempt.link_issued_at,
            linkExpiresAt: attempt.link_expires_at,
            observedAt,
            retryAfterMs: gatewayError?.retryAfterMs ?? 0,
            result: { kind: "qualifying_bank_error", httpStatus: 424 },
          })
          currentState = finalized.state
          const callObservation = {
            dispatched_at: dispatchedAt.toISOString(),
            outcome: "temporary_outage",
            http_status: 424,
            retry_after_ms: gatewayError?.retryAfterMs ?? 0,
            requested_trx: trx ?? null,
            bank_error: true,
            bank_error_unpaid: finalized.terminalOutcome === "bank_error_unpaid",
            slot_id: slotInfo.slot_id,
            slot_kind: slotInfo.kind,
          }
          if (finalized.disposition === "unpaid") {
            await withCartAdmission(container, attempt.cart_id, async () => {
              const latestAttempt = await admissions.retrieveCheckoutAdmission(id)
              const conflict = await hasCheckoutFinancialEffect(container, latestAttempt)
              await admissions.finishSepGatewayCall(
                call.id,
                callObservation,
                observedAt,
                applyFinalizedPatch(finalized, {
                  canRelease: !conflict,
                  disputedAt: conflict ? observedAt : undefined,
                }),
              )
            })
          } else {
            await admissions.finishSepGatewayCall(call.id, callObservation, observedAt, applyFinalizedPatch(finalized))
          }
          return { verify: null, resume: false }
        }

        if (http424 === "conflict" || gatewayError?.category === "authentication") {
          const outcome = http424 === "conflict" ? "mismatch" : "authentication"
          const finalized = finalizeSepSlot({
            slot: slotInfo,
            inquirySlotsCompleted: attempt.inquiry_slots_completed,
            state: currentState,
            linkIssuedAt: attempt.link_issued_at,
            linkExpiresAt: attempt.link_expires_at,
            observedAt,
            result: { kind: "escalate_review", outcome, httpStatus: gatewayError?.status ?? null },
          })
          currentState = finalized.state
          await admissions.finishSepGatewayCall(
            call.id,
            {
              dispatched_at: dispatchedAt.toISOString(),
              outcome,
              http_status: gatewayError?.status ?? null,
              retry_after_ms: gatewayError?.retryAfterMs ?? 0,
              slot_id: slotInfo.slot_id,
              slot_kind: slotInfo.kind,
            },
            observedAt,
            applyFinalizedPatch(finalized, {
              disputedAt: http424 === "conflict" ? observedAt : undefined,
            }),
          )
          return { verify: null, resume: false }
        }

        const outcome = gatewayError ? gatewayError.category : "unknown"
        const finalized = finalizeSepSlot({
          slot: slotInfo,
          inquirySlotsCompleted: attempt.inquiry_slots_completed,
          state: currentState,
          linkIssuedAt: attempt.link_issued_at,
          linkExpiresAt: attempt.link_expires_at,
          observedAt,
          retryAfterMs: gatewayError?.retryAfterMs ?? 0,
          result: { kind: "inconclusive", outcome, httpStatus: gatewayError?.status ?? null },
        })
        currentState = finalized.state
        await admissions.finishSepGatewayCall(
          call.id,
          {
            dispatched_at: dispatchedAt.toISOString(),
            outcome,
            http_status: gatewayError?.status ?? null,
            retry_after_ms: gatewayError?.retryAfterMs ?? 0,
            slot_id: slotInfo.slot_id,
            slot_kind: slotInfo.kind,
          },
          observedAt,
          applyFinalizedPatch(finalized),
        )
        return { verify: null, resume: false }
      }

      const observedAt = clock()
      if (!observation) {
        const finalized = finalizeSepSlot({
          slot: slotInfo,
          inquirySlotsCompleted: attempt.inquiry_slots_completed,
          state: currentState,
          linkIssuedAt: attempt.link_issued_at,
          linkExpiresAt: attempt.link_expires_at,
          observedAt,
          result: { kind: "inconclusive", outcome: "missing" },
        })
        currentState = finalized.state
        await admissions.finishSepGatewayCall(
          call.id,
          { outcome: "missing", dispatched_at: dispatchedAt.toISOString(), slot_id: slotInfo.slot_id, slot_kind: slotInfo.kind },
          observedAt,
          applyFinalizedPatch(finalized),
        )
        return { verify: null, resume: false }
      }

      const { paid_at, ...evidence } = observation
      const matches = (!trx || evidence.trx === trx) && Number.isSafeInteger(evidence.amount) &&
        MathBN.eq(evidence.amount, attempt.amount ?? 0) &&
        (evidence.terminal === null || evidence.terminal === attempt.gateway_expected_terminal)
      const confirmed = matches && evidence.status === 1 && [100, 101].includes(evidence.state)
      const bankErrorState = matches && [-4, -6].includes(evidence.state)
      const negativeClosedState: Exclude<SepTerminalOutcome, "paid" | "bank_error_unpaid"> | null = !matches
        ? null
        : evidence.state === -3 && evidence.status === 0
          ? "canceled"
          : evidence.state === -7 && evidence.status === 0
            ? "verify_expired"
            : evidence.state === 102 && evidence.status === 0
              ? "reversed_unpaid"
              : null
      const expiredUnpaid = matches && ownsTransaction && operation === "inquire" &&
        isExpiredUnpaidInquiry(attempt.link_issued_at, dispatchedAt, evidence)
      const explicitClosed = matches && evidence.status === 0 && evidence.state !== 99 &&
        evidence.original_request_closed === true && evidence.no_outstanding_payment === true
      const negativeTerminal: Exclude<SepTerminalOutcome, "paid" | "bank_error_unpaid"> | null =
        negativeClosedState ?? (expiredUnpaid ? "expired_unpaid" : explicitClosed ? "unpaid" : null)
      const earlyZero = matches && operation === "inquire" && evidence.status === 0 && evidence.state === 0 && !negativeTerminal
      const requiresVerify = matches && evidence.state === 99 && operation === "inquire"
      const verifyWindowOpen = verifyDeadline !== null && observedAt.getTime() < verifyDeadline.getTime()
      const verify = requiresVerify && verifyWindowOpen ? evidence.trx : null
      const missingCallbackForVerify = requiresVerify && verifyDeadline === null
      const verifyWindowElapsedOnInquiry = requiresVerify && verifyDeadline !== null && !verifyWindowOpen

      const link = !attempt.gateway_transaction_id && adapter.link ? adapter.link(evidence.trx) : null
      let claimedRecovery = false
      if (link && matches) {
        try {
          await claimSepPayableLink(container, {
            namespace,
            gateway_transaction_id: evidence.trx,
            payable_link: link,
            purpose: "checkout",
            attempt_id: id,
          })
          claimedRecovery = true
        } catch {
          // Cross-purpose or duplicate claim conflict; hold without binding trx.
        }
      }

      if (link && matches && !claimedRecovery) {
        const finalized = finalizeSepSlot({
          slot: slotInfo,
          inquirySlotsCompleted: attempt.inquiry_slots_completed,
          state: currentState,
          linkIssuedAt: attempt.link_issued_at,
          linkExpiresAt: attempt.link_expires_at,
          observedAt,
          result: { kind: "escalate_review", outcome: "claim_conflict", httpStatus: 200, stateCode: evidence.state, status: evidence.status },
        })
        currentState = finalized.state
        await admissions.finishSepGatewayCall(
          call.id,
          {
            ...evidence, http_status: 200, outcome: "response", dispatched_at: dispatchedAt.toISOString(),
            expired_unpaid: expiredUnpaid, paid_at: paid_at?.toISOString() ?? null,
            slot_id: slotInfo.slot_id, slot_kind: slotInfo.kind,
          },
          observedAt,
          applyFinalizedPatch(finalized, { disputedAt: observedAt }),
        )
        return { verify: null, resume: false }
      }

      if (verify) {
        // Inquiry returning eligible 99 shares the same slot with Verify; do not finalize the slot yet.
        await admissions.finishSepGatewayCall(
          call.id,
          {
            ...evidence, http_status: 200, outcome: "response", dispatched_at: dispatchedAt.toISOString(),
            expired_unpaid: false, paid_at: paid_at?.toISOString() ?? null,
            slot_id: slotInfo.slot_id, slot_kind: slotInfo.kind,
          },
          observedAt,
          claimedRecovery && link ? { gateway_transaction_id: evidence.trx, gateway_link: link } : {},
        )
        return {
          verify,
          resume: false,
          verifyBefore: verifyDeadline!,
          inquiryStatus: evidence.status,
        }
      }

      const finalized = finalizeSepSlot({
        slot: slotInfo,
        inquirySlotsCompleted: attempt.inquiry_slots_completed,
        state: currentState,
        linkIssuedAt: attempt.link_issued_at,
        linkExpiresAt: attempt.link_expires_at,
        observedAt,
        retryAfterMs: verifyWindowElapsedOnInquiry ? remainingBackoffMs(observedAt) : 0,
        result: confirmed
          ? { kind: "confirmed_paid", stateCode: evidence.state }
          : bankErrorState
            ? { kind: "qualifying_bank_error", httpStatus: 200, stateCode: evidence.state }
            : negativeTerminal
              ? { kind: "negative_closed", terminalOutcome: negativeTerminal, stateCode: evidence.state }
              : earlyZero
                ? { kind: "early_unpaid_zero" }
                : !matches || missingCallbackForVerify
                  ? {
                      kind: "escalate_review",
                      outcome: !matches ? "mismatch" : "state_99_review",
                      httpStatus: 200,
                      stateCode: evidence.state,
                      status: evidence.status,
                    }
                  : verifyWindowElapsedOnInquiry
                    ? {
                        kind: "inconclusive",
                        outcome: "verify_window_elapsed",
                        httpStatus: 200,
                        stateCode: evidence.state,
                        status: evidence.status,
                      }
                    : {
                        kind: "inconclusive",
                        outcome: "response",
                        httpStatus: 200,
                        stateCode: evidence.state,
                        status: evidence.status,
                      },
      })
      currentState = finalized.state

      const callObservation = {
        ...evidence,
        http_status: 200,
        outcome: "response",
        dispatched_at: dispatchedAt.toISOString(),
        expired_unpaid: expiredUnpaid,
        paid_at: paid_at?.toISOString() ?? null,
        bank_error: bankErrorState,
        bank_error_unpaid: finalized.terminalOutcome === "bank_error_unpaid",
        slot_id: slotInfo.slot_id,
        slot_kind: slotInfo.kind,
      }

      if (finalized.disposition === "unpaid") {
        await withCartAdmission(container, attempt.cart_id, async () => {
          const latestAttempt = await admissions.retrieveCheckoutAdmission(id)
          const conflict = await hasCheckoutFinancialEffect(container, latestAttempt)
          await admissions.finishSepGatewayCall(
            call.id,
            callObservation,
            observedAt,
            {
              ...(claimedRecovery && link ? { gateway_transaction_id: evidence.trx, gateway_link: link } : {}),
              ...applyFinalizedPatch(finalized, {
                canRelease: !conflict,
                disputedAt: conflict ? observedAt : undefined,
              }),
            },
          )
        })
      } else {
        await admissions.finishSepGatewayCall(
          call.id,
          callObservation,
          observedAt,
          {
            ...(claimedRecovery && link
              ? {
                  gateway_transaction_id: evidence.trx,
                  gateway_link: link,
                  ...(!attempt.link_issued_at
                    ? (({ link_issued_at, link_expires_at }) => ({ link_issued_at, link_expires_at }))(
                        sepIssuanceTiming(attempt.gateway_request_started_at ?? observedAt),
                      )
                    : {}),
                }
              : {}),
            ...applyFinalizedPatch(finalized, {
              observedAt,
              evidence,
              disputedAt: !matches ? observedAt : undefined,
              unpaidPollObserved: earlyZero,
            }),
          },
        )
      }

      return { verify: null, resume: confirmed }
    }

    const inquiry = await observe("inquire", attempt.gateway_transaction_id ?? undefined)
    if (inquiry.verify) {
      return (await observe("verify", inquiry.verify, inquiry.verifyBefore, inquiry.inquiryStatus)).resume
    }
    if (!inquiry.resume && !attempt.payment_session_id) {
      const current = await admissions.retrieveCheckoutAdmission(id)
      if (current.status === "reserved" && current.gateway_transaction_id) {
        await withCartAdmission(container, current.cart_id, () => bindSepSession(container, id))
      }
    }
    return inquiry.resume
  })
  if (!resume) return

  try {
    const ready = await withSepAttempt(container, id, async () => {
      const attempt = await admissions.retrieveCheckoutAdmission(id)
      if (attempt.status !== "verified" || attempt.local_recovery_held || attempt.gateway_disputed_at) return false
      if (attempt.payment_session_id) return true
      const bound = await withCartAdmission(container, attempt.cart_id, () => bindSepSession(container, id))
      if (!bound) {
        await admissions.updateCheckoutAdmissions({ id, status: "review", next_check_at: null, local_recovery_held: true })
      }
      return bound
    })
    if (ready) await completeVerifiedSepWorkflow(container).run({ input: { attempt_id: id } })
  } catch (error) {
    await withSepAttempt(container, id, async () => {
      const attempt = await admissions.retrieveCheckoutAdmission(id)
      if (attempt.status !== "verified") return
      const localRetry = attempt.local_retry_count + 1
      await admissions.updateCheckoutAdmissions({
        id, local_retry_count: localRetry, local_recovery_held: localRetry >= localRetryLimit,
        next_check_at: localRetry >= localRetryLimit ? null : next,
      })
    })
    throw error
  }
}
