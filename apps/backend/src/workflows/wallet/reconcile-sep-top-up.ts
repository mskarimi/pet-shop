import { claimSepPayableLink } from "../claim-sep-payable-link"
import {
  canCallbackPromoteSepSlot,
  claimSepSlot,
  classifySepHttp424,
  finalizeSepSlot,
  readSepReconciliationState,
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
import { MathBN } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"

import { CHECKOUT_ADMISSION_MODULE } from "../../modules/checkout-admission"
import type CheckoutAdmissionService from "../../modules/checkout-admission/service"
import { creditSettlementOnce, recoverSettlementCredit } from "./settlement-credit"
import {
  fixtureGateway,
  isFixtureSepCancelled,
  requireFixtureSep,
  walletFixturePaymentLink,
} from "../../modules/payment-sep/fixture-gateway"
import {
  jibimoClient,
  liveSepEnabled,
  liveSepWalletTopUpConfig,
  resolveConfirmedBankTrackingCode,
  SepGatewayError,
  type GatewayEvidence,
} from "../../modules/payment-sep/jibimo-client"
import {
  resolveSepTerminalLimiter,
  SepTerminalDeferredError,
  SepVerifyWindowElapsedError,
} from "../../modules/payment-sep/terminal-limiter"
import { WALLET_TOP_UP_MODULE } from "../../modules/wallet-top-up"
import type WalletTopUpService from "../../modules/wallet-top-up/service"
import { withCustomerWallet, withWalletTopUpAttempt } from "./wallet-lock"
import { ensureWalletTopUpDiscrepancyReview } from "./discrepancy-review"

export const WALLET_SEP_RETRY_LIMIT = SEP_INQUIRY_SLOT_LIMIT
const WALLET_LOCAL_RETRY_LIMIT = 5
const WALLET_RETRY_MS = 60_000

type TopUpRow = Awaited<ReturnType<WalletTopUpService["retrieveWalletTopUp"]>>

export type WalletSepObservation = GatewayEvidence & {
  paid_at?: Date | null
  original_request_closed?: boolean
  no_outstanding_payment?: boolean
}

export type WalletSepReconciliationAdapter = {
  inquire: (topUp: TopUpRow) => Promise<WalletSepObservation | null>
  verify: (trx: string, requestedAt: Date, verifyBefore?: Date) => Promise<WalletSepObservation | null>
  link?: (trx: string) => string
}

const entity = <T>(value: T | T[]): T => Array.isArray(value) ? value[0] : value

function walletFailureForTerminalOutcome(outcome: SepTerminalOutcome | null) {
  switch (outcome) {
    case "canceled":
      return { status: "cancelled" as const, failure_reason: "payment_cancelled" }
    case "verify_expired":
      return { status: "failed" as const, failure_reason: "payment_verify_expired" }
    case "expired_unpaid":
      return { status: "failed" as const, failure_reason: "payment_expired_unpaid" }
    default:
      return { status: "failed" as const, failure_reason: "payment_unpaid_closed" }
  }
}

export function matchesWalletTopUpObservation(
  topUp: Pick<TopUpRow, "amount" | "gateway_expected_terminal">,
  expectedTrx: string,
  observation: Pick<GatewayEvidence, "trx" | "amount" | "terminal">,
): boolean {
  return (
    observation.trx === expectedTrx &&
    Number.isSafeInteger(observation.amount) &&
    MathBN.eq(observation.amount, topUp.amount) &&
    (observation.terminal === null || observation.terminal === topUp.gateway_expected_terminal)
  )
}

export async function signalWalletSepTopUp(
  container: MedusaContainer,
  trx: string,
  fixture: boolean,
  now = new Date(),
) {
  const admissions = container.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const namespace = fixture ? "fixture" : "live"
  const claim = await admissions.findSepTransactionClaim(namespace, trx)
  if (!claim || claim.purpose !== "wallet_top_up") return null

  const [match] = await topUps.listWalletTopUps(
    { id: claim.attempt_id, gateway: "sep", gateway_transaction_id: trx },
    { take: 1 },
  )
  if (!match || fixture !== !match.gateway_expected_terminal) return null

  return withWalletTopUpAttempt(container, match.id, async () => {
    const topUp = await topUps.retrieveWalletTopUp(match.id)
    const state = readSepReconciliationState(topUp.reconciliation_state)
    const eligibleState = topUp.issuance_state === "issued" && topUp.status === "pending" &&
      topUp.active_unresolved && (fixture || Boolean(topUp.link_issued_at))
    const dispatch = eligibleState && canCallbackPromoteSepSlot({
      callbackReceivedAt: topUp.callback_received_at,
      inFlight: Boolean(topUp.inquiry_slot_started_at || state.active_slot),
      inquirySlotsCompleted: topUp.inquiry_slots_completed,
      state,
      now,
    })
    if (!topUp.callback_received_at) {
      await topUps.updateWalletTopUps({
        id: topUp.id,
        callback_received_at: now,
        ...(dispatch ? { next_check_at: now } : {}),
      })
    }
    return { id: topUp.id, dispatch }
  })
}

export async function reconcileWalletSepTopUp(
  container: MedusaContainer,
  id: string,
  now: Date,
  adapter: WalletSepReconciliationAdapter,
  wallClock?: () => Date,
) {
  const enteredAt = performance.now()
  const clock = wallClock ?? (() => new Date(now.getTime() + Math.floor(performance.now() - enteredAt)))
  const admissions = container.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const next = new Date(now.getTime() + WALLET_RETRY_MS)

  const shouldSettle = await withWalletTopUpAttempt(container, id, async () => {
    const topUp = await topUps.retrieveWalletTopUp(id)
    if (topUp.issuance_state === "issued" && topUp.active_unresolved && topUp.gateway_expected_terminal && !topUp.link_issued_at) {
      const trx = topUp.gateway_transaction_id
      const link = topUp.gateway_link
      const issuedAt = trx ? recordedSepIssuance(topUp.gateway_evidence, trx) : null
      if (trx && link && issuedAt && issuedAt <= now) {
        try {
          await claimSepPayableLink(container, {
            namespace: "live", gateway_transaction_id: trx, payable_link: link, purpose: "wallet_top_up", attempt_id: id,
          })
          const timing = sepIssuanceTiming(issuedAt)
          await topUps.updateWalletTopUps({
            id, ...timing,
            ...(topUp.next_check_at
              ? { next_check_at: topUp.callback_received_at ? now : timing.next_check_at }
              : { issuance_state: "review", status: "processing", failure_reason: "legacy_issuance_review", next_check_at: null }),
          })
          return false
        } catch {
          // A legacy ownership conflict retains the original hold.
        }
      }
      await topUps.updateWalletTopUps({ id, issuance_state: "review", status: "processing", failure_reason: "legacy_issuance_unconfirmed", next_check_at: null })
      return false
    }

    if (topUp.gateway !== "sep" || !topUp.next_check_at || topUp.next_check_at > now) {
      return false
    }

    const namespace = topUp.gateway_expected_terminal ? "live" : "fixture"

    if (topUp.issuance_state === "credited") {
      if (topUp.link_closed_at) {
        await topUps.updateWalletTopUps({ id, active_unresolved: false, next_check_at: null })
        return false
      }
      if (!topUp.gateway_transaction_id) {
        await topUps.updateWalletTopUps({ id, next_check_at: null })
        return false
      }
      const creditedClaim = await admissions.findSepTransactionClaim(namespace, topUp.gateway_transaction_id)
      const ownsCreditedClaim = Boolean(
        creditedClaim && creditedClaim.purpose === "wallet_top_up" && creditedClaim.attempt_id === topUp.id,
      )
      if (creditedClaim && !ownsCreditedClaim) {
        await topUps.updateWalletTopUps({ id, next_check_at: null })
        return false
      }
      for (const abandoned of await topUps.listWalletTopUpGatewayCalls({ top_up_id: id, completed_at: null })) {
        await topUps.finishGatewayCall(abandoned.id, { outcome: "abandoned" }, now, {}, false)
      }
      const processingStarted = Date.now()
      const creditedClock = () => new Date(now.getTime() + Math.max(0, Date.now() - processingStarted))
      const call = await topUps.startGatewayCall(
        { top_up_id: id, operation: "inquire", requested_at: now },
        { next_check_at: next },
      )
      try {
        const observation = await adapter.inquire(topUp)
        const observedAt = creditedClock()
        if (!observation) {
          await topUps.finishGatewayCall(call.id, { outcome: "missing" }, observedAt)
          return false
        }
        const matches = matchesWalletTopUpObservation(topUp, topUp.gateway_transaction_id, observation)
        const reversalConflict = matches && [-3, -7, 102].includes(observation.state)
        const closed = matches && (
          observation.original_request_closed === true ||
          (ownsCreditedClaim && observation.status === 1 && [100, 101].includes(observation.state))
        )
        const nextBankCode =
          matches && observation.status === 1 && [100, 101].includes(observation.state)
            ? resolveConfirmedBankTrackingCode(topUp.bank_tracking_code, observation.bank_tracking_code)
            : null
        const bankCodePatch =
          nextBankCode && nextBankCode !== topUp.bank_tracking_code
            ? { bank_tracking_code: nextBankCode }
            : {}
        await topUps.finishGatewayCall(
          call.id,
          {
            trx: observation.trx,
            amount: observation.amount,
            status: observation.status,
            state: observation.state,
            terminal: observation.terminal,
            bank_tracking_code: observation.bank_tracking_code ?? null,
            http_status: 200,
            outcome: "response",
            correlation_matched: matches,
            original_request_closed: closed,
          },
          observedAt,
          reversalConflict
            ? { failure_reason: "reversal_conflict_requires_reconciliation", next_check_at: null }
            : closed
              ? { link_closed_at: observedAt, active_unresolved: false, next_check_at: null, ...bankCodePatch }
              : bankCodePatch,
        )
        if (reversalConflict) {
          await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
            discrepancy_key: `credited_reversal_${observation.state}:${observation.trx}`,
            source: "gateway_reconciliation",
            summary: "Provider returned reversal/cancellation after original wallet credit settlement.",
            evidence: {
              trx: observation.trx,
              amount: observation.amount,
              state: observation.state,
              status: observation.status,
              store_credit_transaction_id: topUp.store_credit_transaction_id,
            },
          })
        }
      } catch (error) {
        await topUps.finishGatewayCall(
          call.id,
          {
            outcome: error instanceof SepGatewayError ? error.category : "unknown",
            http_status: error instanceof SepGatewayError ? error.status ?? null : null,
          },
          creditedClock(),
        )
      }
      return false
    }

    if (topUp.issuance_state === "verified") {
      return !topUp.local_recovery_held
    }

    if (topUp.issuance_state === "claiming") {
      if (topUp.issuance_claim_expires_at && topUp.issuance_claim_expires_at > now) {
        return false
      }
      if (!topUp.gateway_transaction_id && !topUp.gateway_link) {
        let recovered: WalletSepObservation | null = null
        let fixtureAbsenceProven = false
        if (adapter.link && namespace === "fixture") {
          try {
            recovered = await adapter.inquire(topUp)
            fixtureAbsenceProven = recovered === null
          } catch {
            // An interrupted lookup cannot establish that issuance never happened.
          }
        }

        if (recovered && adapter.link && MathBN.eq(recovered.amount, topUp.amount)) {
          try {
            await claimSepPayableLink(container, {
              namespace,
              gateway_transaction_id: recovered.trx,
              payable_link: adapter.link(recovered.trx),
              purpose: "wallet_top_up",
              attempt_id: id,
            })
            await topUps.updateWalletTopUps({
              id,
              gateway_transaction_id: recovered.trx,
              gateway_link: adapter.link(recovered.trx),
              issuance_state: "issued",
              issuance_claim_token: null,
              issuance_claim_expires_at: null,
              next_check_at: now,
            })
          } catch {
            await topUps.updateWalletTopUps({
              id,
              issuance_state: "review",
              status: "processing",
              issuance_claim_token: null,
              issuance_claim_expires_at: null,
              failure_reason: "transaction_claim_conflict",
              next_check_at: null,
            })
            await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
              discrepancy_key: `claim_conflict:${recovered.trx}`,
              source: "reconciliation",
              summary: "Recovered gateway transaction conflicts with an existing ownership claim.",
              evidence: { trx: recovered.trx },
            })
            return false
          }
        } else {
          await topUps.updateWalletTopUps({
            id,
            status: fixtureAbsenceProven ? "failed" : "processing",
            issuance_state: "abandoned_unknown",
            issuance_claim_token: null,
            issuance_claim_expires_at: null,
            active_unresolved: !fixtureAbsenceProven,
            failure_reason: "issuance_interrupted_unknown",
            next_check_at: null,
          })
          return false
        }
      } else {
        await topUps.updateWalletTopUps({
          id,
          issuance_state: "issued",
          issuance_claim_token: null,
          issuance_claim_expires_at: null,
          next_check_at: now,
        })
      }
    }

    const current = await topUps.retrieveWalletTopUp(id)
    if (current.issuance_state !== "issued" || !current.active_unresolved ||
      current.currency_code !== "irr" || !current.gateway_transaction_id) {
      return false
    }

    const claim = await admissions.findSepTransactionClaim(namespace, current.gateway_transaction_id)
    if (!claim || claim.purpose !== "wallet_top_up" || claim.attempt_id !== current.id) {
      await topUps.updateWalletTopUps({
        id,
        issuance_state: "review",
        status: "processing",
        failure_reason: "transaction_claim_mismatch",
        next_check_at: null,
      })
      await ensureWalletTopUpDiscrepancyReview(topUps, current, {
        discrepancy_key: `claim_mismatch:${current.gateway_transaction_id}`,
        source: "reconciliation",
        summary: "Wallet top-up transaction ownership claim is missing or belongs to another attempt.",
        evidence: { trx: current.gateway_transaction_id, claim_purpose: claim?.purpose ?? null },
      })
      return false
    }

    const prevState = readSepReconciliationState(current.reconciliation_state)
    const review = {
      issuance_state: "review" as const,
      status: "processing" as const,
      failure_reason: "gateway_reconciliation_requires_review",
      next_check_at: null,
    }
    for (const abandoned of await topUps.listWalletTopUpGatewayCalls({ top_up_id: id, completed_at: null })) {
      await topUps.finishGatewayCall(abandoned.id, { outcome: "abandoned" }, now, {}, false)
    }

    const slotClaim = claimSepSlot({
      inquirySlotsCompleted: current.inquiry_slots_completed,
      inquirySlotStartedAt: current.inquiry_slot_started_at,
      inquirySlotReclaimed: current.inquiry_slot_reclaimed,
      state: prevState,
      now,
    })

    const recordExhaustedReview = (slotsCompleted: number) => ensureWalletTopUpDiscrepancyReview(topUps, current, {
      discrepancy_key: `original_payment_review:${current.gateway_transaction_id}`,
      source: "reconciliation",
      summary: "The original SEP top-up requires payment resolution.",
      evidence: { trx: current.gateway_transaction_id, inquiry_slots_completed: slotsCompleted },
    })

    if (slotClaim.action === "review") {
      await topUps.updateWalletTopUps({
        id,
        ...review,
        inquiry_slot_started_at: null,
        inquiry_slot_reclaimed: false,
        reconciliation_state: { ...prevState, active_slot: null, pending_slot: null },
      })
      await recordExhaustedReview(current.inquiry_slots_completed)
      return false
    }

    const expectedAmount = MathBN.convert(current.amount).toNumber()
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
        evidence?: Omit<WalletSepObservation, "paid_at">
        closedAt?: Date | null
        unpaidPollObserved?: boolean
        failureReasonOverride?: string
      } = {},
    ) => {
      const slotMeta = {
        inquiry_slots_completed: finalized.inquirySlotsCompleted,
        inquiry_slot_started_at: null,
        inquiry_slot_reclaimed: false,
        reconciliation_state: finalized.state,
      }
      if (finalized.disposition === "paid" && extra.evidence && extra.observedAt) {
        return {
          ...slotMeta,
          issuance_state: "verified" as const,
          status: "processing" as const,
          verified_at: extra.observedAt,
          verified_amount: extra.evidence.amount,
          gateway_terminal_code: extra.evidence.terminal,
          bank_tracking_code: resolveConfirmedBankTrackingCode(current.bank_tracking_code, extra.evidence.bank_tracking_code),
          link_closed_at: extra.observedAt,
          failure_reason: null,
          next_check_at: extra.observedAt,
        }
      }
      if (finalized.disposition === "unpaid") {
        if (extra.canRelease && extra.observedAt) {
          const mapped = walletFailureForTerminalOutcome(finalized.terminalOutcome)
          return {
            ...slotMeta,
            issuance_state: "terminal_unpaid" as const,
            status: mapped.status,
            failure_reason: mapped.failure_reason,
            link_closed_at: extra.closedAt ?? extra.observedAt,
            active_unresolved: false,
            next_check_at: null,
          }
        }
        return {
          ...slotMeta,
          issuance_state: "review" as const,
          status: "processing" as const,
          failure_reason: extra.failureReasonOverride ?? "gateway_discrepancy_requires_review",
          next_check_at: null,
        }
      }
      if (finalized.disposition === "review") {
        return {
          ...slotMeta,
          issuance_state: "review" as const,
          status: "processing" as const,
          failure_reason: extra.failureReasonOverride ?? review.failure_reason,
          next_check_at: null,
        }
      }
      return {
        ...slotMeta,
        next_check_at: finalized.nextCheckAt,
        ...(extra.unpaidPollObserved ? { unpaid_poll_observed: true } : {}),
      }
    }

    const verifyDeadline = sepVerifyDeadline(current.callback_received_at)
    const remainingBackoffMs = (at: Date) =>
      currentState.backoff_until ? Math.max(0, Date.parse(currentState.backoff_until) - at.getTime()) : 0

    async function observe(
      operation: "inquire" | "verify",
      trx: string,
      verifyBefore?: Date,
      inquiryStatus?: number | null,
    ) {
      if (operation === "verify" && verifyBefore) {
        const preDispatchAt = clock()
        if (preDispatchAt.getTime() >= verifyBefore.getTime()) {
          const finalized = finalizeSepSlot({
            slot: slotInfo,
            inquirySlotsCompleted: current.inquiry_slots_completed,
            state: currentState,
            linkIssuedAt: current.link_issued_at,
            linkExpiresAt: current.link_expires_at,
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
          await topUps.updateWalletTopUps({
            id,
            ...applyFinalizedPatch(finalized, { failureReasonOverride: review.failure_reason }),
          })
          if (finalized.disposition === "review") {
            await recordExhaustedReview(finalized.inquirySlotsCompleted)
          }
          return { verifyTrx: null, settledReady: false }
        }
      }

      const requestedAt = clock()
      const call = await topUps.startGatewayCall(
        { top_up_id: id, operation, requested_at: requestedAt },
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
          inquirySlotsCompleted: current.inquiry_slots_completed,
          state: currentState,
          linkIssuedAt: current.link_issued_at,
          linkExpiresAt: current.link_expires_at,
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
        await topUps.finishGatewayCall(
          call.id,
          { outcome: "verify_window_elapsed", verify_suppressed: true, slot_id: slotInfo.slot_id, slot_kind: slotInfo.kind },
          at,
          applyFinalizedPatch(finalized, { failureReasonOverride: review.failure_reason }),
        )
        if (finalized.disposition === "review") {
          await recordExhaustedReview(finalized.inquirySlotsCompleted)
        }
        return { verifyTrx: null, settledReady: false }
      }
      if (verifyBefore && dispatchedAt.getTime() >= verifyBefore.getTime()) {
        return finishVerifyWindowElapsed(dispatchedAt)
      }

      let observation: WalletSepObservation | null
      try {
        observation =
          operation === "verify"
            ? await adapter.verify(trx, dispatchedAt, verifyBefore)
            : await adapter.inquire(current)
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
          await topUps.finishGatewayCall(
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
          await topUps.updateWalletTopUps({
            id,
            inquiry_slot_started_at: null,
            inquiry_slot_reclaimed: false,
            reconciliation_state: { ...prevState, active_slot: null },
            next_check_at: deferUntil,
          })
          return { verifyTrx: null, settledReady: false }
        }
        const gatewayError = error instanceof SepGatewayError ? error : null
        const http424 = gatewayError
          ? classifySepHttp424(gatewayError, {
              trx,
              amount: expectedAmount,
              terminal: current.gateway_expected_terminal,
            })
          : "none"

        if (http424 === "qualifying") {
          const finalized = finalizeSepSlot({
            slot: slotInfo,
            inquirySlotsCompleted: current.inquiry_slots_completed,
            state: currentState,
            linkIssuedAt: current.link_issued_at,
            linkExpiresAt: current.link_expires_at,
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
            requested_trx: trx,
            bank_error: true,
            bank_error_unpaid: finalized.terminalOutcome === "bank_error_unpaid",
            slot_id: slotInfo.slot_id,
            slot_kind: slotInfo.kind,
          }
          if (finalized.disposition === "unpaid") {
            let blockedByFinancial = false
            await withCustomerWallet(container, current.customer_id, "irr", async () => {
              const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
              const [account] = await storeCredit.listStoreCreditAccounts({
                customer_id: current.customer_id,
                currency_code: "irr",
              }, { take: 1 })
              const postedCredit = account && await recoverSettlementCredit(storeCredit, {
                account_id: account.id,
                customer_id: current.customer_id,
                currency_code: "irr",
                amount: expectedAmount,
                reference: "wallet_top_up",
                reference_id: id,
              })
              blockedByFinancial = Boolean(postedCredit || current.store_credit_transaction_id || current.verified_at)
              await topUps.finishGatewayCall(
                call.id,
                callObservation,
                observedAt,
                applyFinalizedPatch(finalized, {
                  canRelease: !blockedByFinancial,
                  observedAt,
                  closedAt: observedAt,
                }),
              )
            })
            if (blockedByFinancial) {
              await ensureWalletTopUpDiscrepancyReview(topUps, current, {
                discrepancy_key: `bank_error_financial_conflict:${trx}`,
                source: "gateway_reconciliation",
                summary: "Qualifying bank-error unpaid closure conflicts with an existing wallet credit.",
                evidence: { trx, http_status: 424, store_credit_transaction_id: current.store_credit_transaction_id },
              })
            }
          } else {
            await topUps.finishGatewayCall(
              call.id,
              callObservation,
              observedAt,
              applyFinalizedPatch(finalized, { failureReasonOverride: review.failure_reason }),
            )
            if (finalized.disposition === "review") {
              await recordExhaustedReview(finalized.inquirySlotsCompleted)
            }
          }
          return { verifyTrx: null as string | null, settledReady: false }
        }

        if (http424 === "conflict" || gatewayError?.category === "authentication") {
          const outcome = http424 === "conflict" ? "mismatch" : "authentication"
          const finalized = finalizeSepSlot({
            slot: slotInfo,
            inquirySlotsCompleted: current.inquiry_slots_completed,
            state: currentState,
            linkIssuedAt: current.link_issued_at,
            linkExpiresAt: current.link_expires_at,
            observedAt,
            result: { kind: "escalate_review", outcome, httpStatus: gatewayError?.status ?? null },
          })
          currentState = finalized.state
          await topUps.finishGatewayCall(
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
              failureReasonOverride: http424 === "conflict" ? "gateway_discrepancy_requires_review" : review.failure_reason,
            }),
          )
          if (http424 === "conflict") {
            await ensureWalletTopUpDiscrepancyReview(topUps, current, {
              discrepancy_key: `gateway_${operation}_424_conflict_${trx}`,
              source: "gateway_reconciliation",
              summary: "HTTP 424 response contained conflicting identifiers or amounts.",
              evidence: { operation, trx, http_status: 424 },
            })
          } else {
            await recordExhaustedReview(finalized.inquirySlotsCompleted)
          }
          return { verifyTrx: null as string | null, settledReady: false }
        }

        const outcome = gatewayError ? gatewayError.category : "unknown"
        const finalized = finalizeSepSlot({
          slot: slotInfo,
          inquirySlotsCompleted: current.inquiry_slots_completed,
          state: currentState,
          linkIssuedAt: current.link_issued_at,
          linkExpiresAt: current.link_expires_at,
          observedAt,
          retryAfterMs: gatewayError?.retryAfterMs ?? 0,
          result: { kind: "inconclusive", outcome, httpStatus: gatewayError?.status ?? null },
        })
        currentState = finalized.state
        await topUps.finishGatewayCall(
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
          applyFinalizedPatch(finalized, { failureReasonOverride: review.failure_reason }),
        )
        if (finalized.disposition === "review") {
          await recordExhaustedReview(finalized.inquirySlotsCompleted)
        }
        return { verifyTrx: null as string | null, settledReady: false }
      }

      const observedAt = clock()
      if (!observation) {
        const finalized = finalizeSepSlot({
          slot: slotInfo,
          inquirySlotsCompleted: current.inquiry_slots_completed,
          state: currentState,
          linkIssuedAt: current.link_issued_at,
          linkExpiresAt: current.link_expires_at,
          observedAt,
          result: { kind: "inconclusive", outcome: "missing" },
        })
        currentState = finalized.state
        await topUps.finishGatewayCall(
          call.id,
          { outcome: "missing", dispatched_at: dispatchedAt.toISOString(), slot_id: slotInfo.slot_id, slot_kind: slotInfo.kind },
          observedAt,
          applyFinalizedPatch(finalized, { failureReasonOverride: review.failure_reason }),
        )
        if (finalized.disposition === "review") {
          await recordExhaustedReview(finalized.inquirySlotsCompleted)
        }
        return { verifyTrx: null, settledReady: false }
      }

      const { paid_at, ...evidence } = observation
      const matches = matchesWalletTopUpObservation(current, trx, evidence)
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
      const expiredUnpaid = matches && operation === "inquire" &&
        isExpiredUnpaidInquiry(current.link_issued_at, dispatchedAt, evidence)
      const explicitClosed = matches && evidence.status === 0 && evidence.state !== 99 &&
        evidence.original_request_closed === true && evidence.no_outstanding_payment === true
      const negativeTerminal: Exclude<SepTerminalOutcome, "paid" | "bank_error_unpaid"> | null =
        negativeClosedState ?? (expiredUnpaid ? "expired_unpaid" : explicitClosed ? "unpaid" : null)
      const earlyZero = matches && operation === "inquire" && evidence.status === 0 && evidence.state === 0 && !negativeTerminal
      const requiresVerify = matches && evidence.state === 99 && operation === "inquire"
      const verifyWindowOpen = verifyDeadline !== null && observedAt.getTime() < verifyDeadline.getTime()
      const verifyTrx = requiresVerify && verifyWindowOpen ? evidence.trx : null
      const missingCallbackForVerify = requiresVerify && verifyDeadline === null
      const verifyWindowElapsedOnInquiry = requiresVerify && verifyDeadline !== null && !verifyWindowOpen

      if (verifyTrx) {
        await topUps.finishGatewayCall(
          call.id,
          {
            ...evidence,
            dispatched_at: dispatchedAt.toISOString(),
            expired_unpaid: false,
            http_status: 200,
            outcome: "response",
            paid_at: paid_at?.toISOString() ?? null,
            slot_id: slotInfo.slot_id,
            slot_kind: slotInfo.kind,
          },
          observedAt,
          {},
        )
        return {
          verifyTrx,
          settledReady: false,
          verifyBefore: verifyDeadline!,
          inquiryStatus: evidence.status,
        }
      }

      const finalized = finalizeSepSlot({
        slot: slotInfo,
        inquirySlotsCompleted: current.inquiry_slots_completed,
        state: currentState,
        linkIssuedAt: current.link_issued_at,
        linkExpiresAt: current.link_expires_at,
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
        dispatched_at: dispatchedAt.toISOString(),
        expired_unpaid: expiredUnpaid,
        http_status: 200,
        outcome: "response",
        paid_at: paid_at?.toISOString() ?? null,
        bank_error: bankErrorState,
        bank_error_unpaid: finalized.terminalOutcome === "bank_error_unpaid",
        slot_id: slotInfo.slot_id,
        slot_kind: slotInfo.kind,
      }

      let financialConflictOnUnpaid = false
      if (finalized.disposition === "unpaid") {
        await withCustomerWallet(container, current.customer_id, "irr", async () => {
          const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
          const [account] = await storeCredit.listStoreCreditAccounts({
            customer_id: current.customer_id, currency_code: "irr",
          }, { take: 1 })
          const postedCredit = account && await recoverSettlementCredit(storeCredit, {
            account_id: account.id, customer_id: current.customer_id, currency_code: "irr",
            amount: evidence.amount, reference: "wallet_top_up", reference_id: id,
          })
          financialConflictOnUnpaid = Boolean(postedCredit || current.store_credit_transaction_id || current.verified_at)
          await topUps.finishGatewayCall(
            call.id,
            callObservation,
            observedAt,
            applyFinalizedPatch(finalized, {
              canRelease: !financialConflictOnUnpaid,
              observedAt,
              closedAt: observedAt,
            }),
          )
        })
      } else {
        await topUps.finishGatewayCall(
          call.id,
          callObservation,
          observedAt,
          applyFinalizedPatch(finalized, {
            observedAt,
            evidence,
            unpaidPollObserved: earlyZero,
            failureReasonOverride: !matches || missingCallbackForVerify
              ? "gateway_discrepancy_requires_review"
              : review.failure_reason,
          }),
        )
      }

      if (financialConflictOnUnpaid || !matches || missingCallbackForVerify) {
        await ensureWalletTopUpDiscrepancyReview(topUps, current, {
          discrepancy_key: financialConflictOnUnpaid
            ? `unpaid_financial_conflict_${evidence.state}:${evidence.trx}`
            : `gateway_${operation}_${evidence.state}_${evidence.trx}`,
          source: "gateway_reconciliation",
          summary: financialConflictOnUnpaid
            ? "Negative or reversal gateway outcome conflicts with an existing wallet credit."
            : !matches
              ? "Gateway evidence mismatch or disputed state requires manual review."
              : "Gateway state 99 missing eligible callback timestamp for 30-minute Verify window.",
          evidence: {
            operation,
            trx: evidence.trx,
            amount: evidence.amount,
            expected_amount: expectedAmount,
            state: evidence.state,
            status: evidence.status,
            terminal: evidence.terminal,
          },
        })
      } else if (finalized.disposition === "review") {
        await recordExhaustedReview(finalized.inquirySlotsCompleted)
      }

      return { verifyTrx: null, settledReady: confirmed }
    }

    const inquiry = await observe("inquire", current.gateway_transaction_id)
    const result = inquiry.verifyTrx
      ? await observe("verify", inquiry.verifyTrx, inquiry.verifyBefore, inquiry.inquiryStatus)
      : inquiry
    return result.settledReady
  })

  if (!shouldSettle) return

  try {
    await withWalletTopUpAttempt(container, id, async () => {
      const topUp = await topUps.retrieveWalletTopUp(id)
      if (
        topUp.gateway !== "sep" ||
        topUp.issuance_state !== "verified" ||
        !topUp.verified_at ||
        topUp.local_recovery_held ||
        topUp.currency_code !== "irr" ||
        !topUp.gateway_transaction_id
      ) {
        return
      }

      const amount = MathBN.convert(topUp.amount).toNumber()
      const verifiedAmount = MathBN.convert(topUp.verified_amount ?? 0).toNumber()
      if (!Number.isSafeInteger(amount) || amount <= 0 || verifiedAmount !== amount) {
        await topUps.updateWalletTopUps({
          id,
          issuance_state: "review",
          status: "processing",
          local_recovery_held: true,
          failure_reason: "verified_amount_mismatch",
          next_check_at: null,
        })
        await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
          discrepancy_key: `amount_mismatch:${topUp.gateway_transaction_id}`,
          source: "settlement",
          summary: "Verified amount does not match requested top-up amount.",
          evidence: { amount, verified_amount: verifiedAmount },
        })
        return
      }

      const namespace = topUp.gateway_expected_terminal ? "live" : "fixture"
      const claim = await admissions.findSepTransactionClaim(namespace, topUp.gateway_transaction_id)
      if (!claim || claim.purpose !== "wallet_top_up" || claim.attempt_id !== topUp.id) {
        await topUps.updateWalletTopUps({
          id,
          issuance_state: "review",
          status: "processing",
          local_recovery_held: true,
          failure_reason: "transaction_claim_mismatch",
          next_check_at: null,
        })
        await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
          discrepancy_key: `settlement_claim_mismatch:${topUp.gateway_transaction_id}`,
          source: "settlement",
          summary: "Ownership claim check failed before wallet credit settlement.",
          evidence: { trx: topUp.gateway_transaction_id },
        })
        return
      }

      await withCustomerWallet(container, topUp.customer_id, topUp.currency_code, async () => {
        const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
        const [existingAccount] = await storeCredit.listStoreCreditAccounts(
          { customer_id: topUp.customer_id, currency_code: topUp.currency_code },
          { take: 1 },
        )

        if (topUp.store_credit_account_id && topUp.store_credit_account_id !== existingAccount?.id) {
          await topUps.updateWalletTopUps({
            id,
            issuance_state: "review",
            status: "processing",
            local_recovery_held: true,
            failure_reason: "wallet_credit_requires_review",
            next_check_at: null,
          })
          await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
            discrepancy_key: `account_mismatch:${topUp.id}`,
            source: "settlement",
            summary: "Recorded store credit account ID does not match customer wallet account.",
            evidence: {
              recorded_account_id: topUp.store_credit_account_id,
              actual_account_id: existingAccount?.id ?? null,
            },
          })
          return
        }

        const settlementInput = (accountId: string) => ({
          account_id: accountId,
          customer_id: topUp.customer_id,
          currency_code: topUp.currency_code,
          amount,
          reference: "wallet_top_up" as const,
          reference_id: topUp.id,
        })

        const recovered = existingAccount
          ? await recoverSettlementCredit(storeCredit, settlementInput(existingAccount.id))
          : null

        if (recovered && existingAccount) {
          if (topUp.store_credit_transaction_id && topUp.store_credit_transaction_id !== recovered.id) {
            await topUps.updateWalletTopUps({
              id,
              issuance_state: "review",
              status: "processing",
              local_recovery_held: true,
              failure_reason: "wallet_credit_requires_review",
              next_check_at: null,
            })
            await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
              discrepancy_key: `credit_tx_mismatch:${recovered.id}`,
              source: "settlement",
              summary: "Recovered ledger credit transaction ID differs from recorded transaction ID.",
              evidence: {
                recorded_tx_id: topUp.store_credit_transaction_id,
                recovered_tx_id: recovered.id,
              },
            })
            return
          }

          await topUps.updateWalletTopUps({
            id,
            status: "succeeded",
            issuance_state: "credited",
            store_credit_account_id: existingAccount.id,
            store_credit_transaction_id: recovered.id,
            ...(topUp.original_resolution ? {
              original_resolution: { ...topUp.original_resolution, store_credit_transaction_id: recovered.id },
            } : {}),
            failure_reason: null,
            processed_at: topUp.processed_at ?? now,
            active_unresolved: !topUp.link_closed_at,
            next_check_at: topUp.link_closed_at || topUp.gateway_expected_terminal ? null : next,
          })
          return
        }

        if (topUp.store_credit_transaction_id) {
          await topUps.updateWalletTopUps({
            id,
            issuance_state: "review",
            status: "processing",
            local_recovery_held: true,
            failure_reason: "wallet_credit_requires_review",
            next_check_at: null,
          })
          await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
            discrepancy_key: `missing_recorded_credit:${topUp.store_credit_transaction_id}`,
            source: "settlement",
            summary: "Recorded credit transaction ID could not be recovered in ledger.",
            evidence: { recorded_tx_id: topUp.store_credit_transaction_id },
          })
          return
        }

        const account =
          existingAccount ??
          (await storeCredit.createStoreCreditAccounts({
            customer_id: topUp.customer_id,
            currency_code: topUp.currency_code,
          }))

        await topUps.updateWalletTopUps({
          id,
          status: "processing",
          store_credit_account_id: account.id,
          verification_metadata: {
            gateway: "sep",
            trx: topUp.gateway_transaction_id,
            amount,
            reference: topUp.payment_reference,
            currency_code: topUp.currency_code,
            verified_at: topUp.verified_at?.toISOString() ?? null,
          },
        })

        const posted = await creditSettlementOnce(storeCredit, settlementInput(account.id))
        await topUps.updateWalletTopUps({
          id,
          status: "succeeded",
          issuance_state: "credited",
          store_credit_account_id: account.id,
          store_credit_transaction_id: posted.id,
          ...(topUp.original_resolution ? {
            original_resolution: { ...topUp.original_resolution, store_credit_transaction_id: posted.id },
          } : {}),
          failure_reason: null,
          processed_at: now,
          active_unresolved: !topUp.link_closed_at,
          next_check_at: topUp.link_closed_at || topUp.gateway_expected_terminal ? null : next,
        })
      })
    })
  } catch (error) {
    await withWalletTopUpAttempt(container, id, async () => {
      const topUp = await topUps.retrieveWalletTopUp(id)
      if (topUp.issuance_state !== "verified") return
      const localRetry = topUp.local_retry_count + 1
      const held = localRetry >= WALLET_LOCAL_RETRY_LIMIT
      await topUps.updateWalletTopUps({
        id,
        local_retry_count: localRetry,
        local_recovery_held: held,
        next_check_at: held ? null : next,
      })
    })
    throw error
  }
}

export async function reconcileFixtureWalletSep(
  container: MedusaContainer,
  id: string,
  now: Date,
) {
  requireFixtureSep()
  const admissions = container.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const topUp = await topUps.retrieveWalletTopUp(id)
  if (topUp.gateway !== "sep" || topUp.gateway_expected_terminal) return

  const gateway = fixtureGateway(admissions)
  function observe(transaction: Awaited<ReturnType<typeof gateway.inquire>>) {
    if (!transaction || transaction.attempt_id !== id) return null
    const cancelled = !transaction.verified_at && !transaction.paid_at && isFixtureSepCancelled(transaction.id)
    return {
      trx: transaction.id,
      amount: MathBN.convert(transaction.amount).toNumber(),
      terminal: null,
      status: transaction.verified_at ? 1 : 0,
      state: transaction.verified_at ? 100 : transaction.paid_at ? 99 : cancelled ? -3 : 0,
      paid_at: transaction.paid_at,
      bank_tracking_code: transaction.bank_tracking_code ?? null,
      original_request_closed: cancelled || Boolean(transaction.closed_at && transaction.closed_at <= now),
      no_outstanding_payment: !transaction.paid_at && !transaction.verified_at,
    }
  }

  await reconcileWalletSepTopUp(container, id, now, {
    link: walletFixturePaymentLink,
    inquire: async (current) =>
      observe(
        current.gateway_transaction_id
          ? await gateway.inquire(current.gateway_transaction_id)
          : await gateway.findByAttempt(id),
      ),
    verify: async (trx, requestedAt) => observe(await gateway.verify(trx, requestedAt)),
  })
}

export function createLiveWalletSepAdapter(
  gateway: Pick<ReturnType<typeof jibimoClient>, "inquire" | "verify">,
  clock: () => Date = () => new Date(),
): WalletSepReconciliationAdapter {
  return {
    inquire: (current) =>
      current.gateway_transaction_id
        ? gateway.inquire(current.gateway_transaction_id, {
            priority: current.callback_received_at ? "callback" : "fallback",
            purpose: "wallet_top_up",
            deadlineAt: sepVerifyDeadline(current.callback_received_at) ?? current.next_check_at ?? clock(),
          })
        : Promise.resolve(null),
    verify: (trx, _requestedAt, verifyBefore) =>
      gateway.verify(trx, {
        priority: "verify",
        purpose: "wallet_top_up",
        deadlineAt: verifyBefore ?? new Date(clock().getTime() + SEP_VERIFY_WINDOW_MS),
        beforeSend: verifyBefore ? () => clock().getTime() < verifyBefore.getTime() : undefined,
      }),
  }
}

export async function reconcileLiveWalletSep(
  container: MedusaContainer,
  id: string,
  now: Date,
) {
  if (!liveSepEnabled()) return
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const topUp = await topUps.retrieveWalletTopUp(id)
  if (topUp.gateway !== "sep" || !topUp.gateway_expected_terminal) return

  const gateway = jibimoClient(liveSepWalletTopUpConfig(), fetch, resolveSepTerminalLimiter(container))
  await reconcileWalletSepTopUp(container, id, now, createLiveWalletSepAdapter(gateway), () => new Date())
}
