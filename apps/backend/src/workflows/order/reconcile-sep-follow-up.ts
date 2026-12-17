import type { MedusaContainer } from "@medusajs/framework/types"
import { MathBN, Modules } from "@medusajs/framework/utils"
import { ORDER_CANCELLATION_MODULE } from "../../modules/order-cancellation"
import type OrderCancellationService from "../../modules/order-cancellation/service"
import { type GatewayEvidence, resolveConfirmedBankTrackingCode, SepGatewayError } from "../../modules/payment-sep/jibimo-client"
import { SepTerminalDeferredError } from "../../modules/payment-sep/terminal-limiter"
import { checkoutAdmissions } from "../cart/admission"
import { withSepAttempt } from "../cart/start-fixture-sep"
import { finalizeSepUnpaidOrderLocked } from "./finalize-sep-unpaid-order"
import { withOrderSettlement } from "./shipment-permission"
import {
  applyTwoCheckOutcome,
  automaticFollowUpAt,
  isTwoCheckFollowUpState,
  nextTwoCheckDueAt,
  nextTwoCheckPendingIndex,
  qualifiesForApproval,
  readSepFollowUpState,
  SEP_FOLLOW_UP_TIMEOUT_MS,
  type LegacySepFollowUpState,
  type SepInquiryResult,
  type TwoCheckFollowUpState,
} from "./sep-follow-up-state"

const claimLifetimeMs = SEP_FOLLOW_UP_TIMEOUT_MS + 5_000
type Attempt = Awaited<ReturnType<ReturnType<typeof checkoutAdmissions>["retrieveCheckoutAdmission"]>>
type Inquiry = (trx: string) => Promise<GatewayEvidence | null>

function finishState(state: LegacySepFollowUpState, callId: string, result: SepInquiryResult, due: Date) {
  const automatic = state.active?.automatic
  state.active = undefined
  if (automatic) {
    const slot = state.automatic.find((slot) => slot.call_id === callId)
    if (!slot) throw new Error("Missing automatic SEP inquiry slot")
    slot.result = result
    const canContinue = qualifiesForApproval(result) || result === "abandoned"
    state.closed = !canContinue || automaticFollowUpAt(state, due) === null
  } else {
    state.operator = undefined
  }
  if (result === "abandoned" || (!qualifiesForApproval(result) && result !== "matching" && result !== "discrepancy")) {
    state.uncertain = true
  }
  if (result === "matching" || result === "discrepancy") {
    state.uncertain = false
    if (result === "matching") state.matching_call_id = callId
  }
  return state
}

function interpret(attempt: Attempt, evidence: GatewayEvidence | null): SepInquiryResult {
  if (
    !evidence ||
    evidence.trx !== attempt.gateway_transaction_id ||
    !MathBN.eq(evidence.amount, attempt.amount ?? 0) ||
    (evidence.terminal !== null && evidence.terminal !== attempt.gateway_expected_terminal)
  ) {
    return "discrepancy"
  }
  if (evidence.status === 1 && [100, 101].includes(evidence.state)) return "matching"
  // The documented indeterminate Verify state supplies no financial decision.
  if (evidence.state === -6) return "unknown"
  return "discrepancy"
}

function interpretTwoCheck(
  attempt: Attempt,
  evidence: GatewayEvidence | null,
  failure?: SepGatewayError,
  expired = false,
): { outcome: "success" | "failed"; result: SepInquiryResult } {
  if (expired) return { outcome: "failed", result: "abandoned" }
  if (failure) return { outcome: "failed", result: failure.category }
  if (!evidence) return { outcome: "failed", result: "invalid_response" }
  const correlated =
    evidence.trx === attempt.gateway_transaction_id &&
    MathBN.eq(evidence.amount, attempt.amount ?? 0) &&
    (evidence.terminal === null || evidence.terminal === attempt.gateway_expected_terminal)
  if (!correlated) return { outcome: "failed", result: "discrepancy" }
  if (evidence.status === 1 && (evidence.state === 100 || evidence.state === 101)) {
    return { outcome: "success", result: "matching" }
  }
  if (evidence.state === -6) return { outcome: "failed", result: "unknown" }
  return { outcome: "failed", result: "discrepancy" }
}

function maxBackoffIso(existing: string | undefined, completedAt: Date, retryAfterMs: number): string | undefined {
  const prevMs = existing ? Date.parse(existing) : 0
  const nextMs = completedAt.getTime() + Math.max(1_000, retryAfterMs)
  const maxMs = Math.max(Number.isFinite(prevMs) ? prevMs : 0, nextMs)
  return maxMs > completedAt.getTime() ? new Date(maxMs).toISOString() : undefined
}

export async function reconcileSepFollowUp(container: MedusaContainer, id: string, now: Date, inquire: Inquiry) {
  const admissions = checkoutAdmissions(container)
  const withAttemptAndOrder = <T>(run: (attempt: Attempt, orderId: string, due: Date, trx: string) => Promise<T>) =>
    withSepAttempt(container, id, async () => {
      const { order_id } = await admissions.retrieveCheckoutAdmission(id)
      if (!order_id) return
      return withOrderSettlement(container, order_id, async () => {
        const attempt = await admissions.retrieveCheckoutAdmission(id)
        const { order_id: orderId, gateway_transaction_id: trx, follow_up_due_at: due } = attempt
        if (attempt.status !== "applied" || attempt.method !== "sep" || orderId !== order_id || !trx || !due || due > now) return
        return run(attempt, orderId, due, trx)
      })
    })

  const claimed = await withAttemptAndOrder(async (attempt, orderId, due, trx) => {
    const parsedControl = readSepFollowUpState(attempt.follow_up_control)

    if (isTwoCheckFollowUpState(parsedControl)) {
      let control: TwoCheckFollowUpState = parsedControl
      if (control.outcome === "terminal_unpaid") {
        const terminal = control.terminal_unpaid
        if (!terminal?.order_canceled_at || !terminal?.status_updated_at) {
          if (!attempt.next_check_at || attempt.next_check_at <= now) {
            await finalizeSepUnpaidOrderLocked(container, id, orderId, now)
          }
        } else if (attempt.next_check_at !== null) {
          await admissions.updateCheckoutAdmissions({ id, next_check_at: null })
        }
        return
      }
      if (control.outcome === "permitted" || control.financial_review) return

      const [audit] = await container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE).listOrderCancellations(
        { order_id: orderId, status: ["pending", "failed", "completed"] },
        { take: 1 },
      )
      const order = await container.resolve(Modules.ORDER).retrieveOrder(orderId)
      if (audit || order.status === "canceled") {
        if (attempt.next_check_at !== null) {
          await admissions.updateCheckoutAdmissions({ id, next_check_at: null })
        }
        return
      }

      if (control.active) {
        if (Date.parse(control.active.expires_at) > now.getTime()) return
        const staleActive = control.active
        const applied = applyTwoCheckOutcome(control, {
          checkpointIndex: staleActive.checkpoint_index,
          callId: staleActive.call_id,
          dispatchedAt: new Date(staleActive.started_at),
          completedAt: now,
          outcome: "failed",
          result: "abandoned",
        })
        control = applied.state
        await admissions.finishSepGatewayCall(
          staleActive.call_id,
          {
            outcome: "abandoned",
            cycle: staleActive.cycle,
            checkpoint_index: staleActive.checkpoint_index,
            checkpoint_id: staleActive.checkpoint_id,
            checkpoint_outcome: "failed",
            dispatched_at: staleActive.started_at,
          },
          now,
          {
            follow_up_control: control,
            next_check_at: applied.nextCheckAt,
          },
        )
        if (control.outcome === "terminal_unpaid") {
          await finalizeSepUnpaidOrderLocked(container, id, orderId, now)
          return
        }
      }

      const pendingIndex = nextTwoCheckPendingIndex(control)
      const eligibleAt = nextTwoCheckDueAt(control)
      if (!pendingIndex || !eligibleAt || eligibleAt > now || (!control.active && attempt.next_check_at && attempt.next_check_at > now)) {
        return
      }

      const checkpoint = control.checkpoints[pendingIndex - 1]
      const expires = new Date(now.getTime() + claimLifetimeMs)
      const call = await admissions.startSepGatewayCall({ attempt_id: id, operation: "inquire", requested_at: now }, (callId) => ({
        follow_up_control: {
          ...control,
          active: {
            cycle: control.cycle,
            checkpoint_index: pendingIndex,
            checkpoint_id: checkpoint.id,
            call_id: callId,
            started_at: now.toISOString(),
            expires_at: expires.toISOString(),
          },
        },
        next_check_at: expires,
      }))
      return { kind: "two_check" as const, call, trx }
    }

    let control: LegacySepFollowUpState = parsedControl
    if (control.active) {
      if (Date.parse(control.active.expires_at) > now.getTime()) return
      const staleId = control.active.call_id
      control = finishState(control, staleId, "abandoned", due)
      await admissions.finishSepGatewayCall(staleId, { outcome: "abandoned" }, now, {
        follow_up_control: control,
        next_check_at: automaticFollowUpAt(control, due),
      })
    }

    // Already verified legacy fixture follow-up results remain readable.
    if (!attempt.follow_up_control && attempt.follow_up_passed_at) return
    const automatic = !control.operator
    const eligibleAt = automatic ? automaticFollowUpAt(control, due) : new Date(control.operator!.run_at)
    if (!eligibleAt || eligibleAt > now || (!control.active && attempt.next_check_at && attempt.next_check_at > now)) return

    const expires = new Date(now.getTime() + claimLifetimeMs)
    const call = await admissions.startSepGatewayCall({ attempt_id: id, operation: "inquire", requested_at: now }, (callId) => ({
      follow_up_control: {
        ...control,
        last_started_at: now.toISOString(),
        active: { call_id: callId, expires_at: expires.toISOString(), automatic },
        automatic: automatic ? [...control.automatic, { call_id: callId, started_at: now.toISOString(), result: null }] : control.automatic,
      },
      next_check_at: expires,
    }))
    return { kind: "legacy" as const, call, trx }
  })
  if (!claimed) return

  const started = Date.now()
  let evidence: GatewayEvidence | null = null
  let failure: SepGatewayError | undefined
  try {
    evidence = await inquire(claimed.trx)
  } catch (error) {
    failure = error instanceof SepGatewayError ? error : new SepGatewayError("unknown", undefined, "unknown")
  }
  const completedAt = new Date(now.getTime() + Math.max(0, Date.now() - started))

  await withAttemptAndOrder(async (attempt, orderId, due, trx) => {
    const state = readSepFollowUpState(attempt.follow_up_control)
    const callId = claimed.call.id

    if (isTwoCheckFollowUpState(state)) {
      if (state.active?.call_id !== callId || trx !== claimed.trx) return
      const active = state.active
      if (failure instanceof SepTerminalDeferredError) {
        const nextBackoff = maxBackoffIso(state.backoff_until, completedAt, failure.retryAfterMs)
        const nextState: TwoCheckFollowUpState = {
          ...state,
          active: undefined,
          ...(nextBackoff ? { backoff_until: nextBackoff } : {}),
        }
        await admissions.finishSepGatewayCall(
          callId,
          {
            outcome: "deferred",
            defer_reason: failure.deferReason,
            request_not_sent: true,
            retry_after_ms: failure.retryAfterMs,
            cycle: active.cycle,
            checkpoint_index: active.checkpoint_index,
            checkpoint_id: active.checkpoint_id,
            dispatched_at: active.started_at,
          },
          completedAt,
          {},
          false,
        )
        await admissions.updateCheckoutAdmissions({
          id,
          follow_up_control: nextState,
          next_check_at: nextTwoCheckDueAt(nextState),
        })
        return
      }

      const expired = Date.parse(active.expires_at) <= completedAt.getTime()
      const { outcome, result } = interpretTwoCheck(attempt, evidence, failure, expired)
      const retryAfterMs = failure?.retryAfterMs ?? 0
      const applied = applyTwoCheckOutcome(state, {
        checkpointIndex: active.checkpoint_index,
        callId,
        dispatchedAt: new Date(active.started_at),
        completedAt,
        outcome,
        result,
        retryAfterMs,
      })

      let nextState = applied.state
      let nextCheckAt = applied.nextCheckAt

      const [audit] = await container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE).listOrderCancellations(
        { order_id: orderId, status: ["pending", "failed", "completed"] },
        { take: 1 },
      )
      const order = await container.resolve(Modules.ORDER).retrieveOrder(orderId)

      if (audit && nextState.outcome === "terminal_unpaid") {
        nextState = {
          ...nextState,
          financial_review: {
            call_id: callId,
            at: completedAt.toISOString(),
            order_id: orderId,
            gateway_transaction_id: trx,
            cancellation_id: audit.id,
            cancellation_credit_transaction_id: audit.store_credit_transaction_id ?? null,
          },
        }
        nextCheckAt = null
      }

      let markFollowUpPassed = false
      if (nextState.outcome === "permitted") {
        if (order.status === "canceled") {
          delete nextState.matching_call_id
          delete nextState.matching_call_ids
          nextCheckAt = null
        } else {
          markFollowUpPassed = !attempt.follow_up_passed_at
        }
      }

      const observation =
        result === "abandoned"
          ? {
              outcome: result,
              cycle: active.cycle,
              checkpoint_index: active.checkpoint_index,
              checkpoint_id: active.checkpoint_id,
              checkpoint_outcome: outcome,
              dispatched_at: active.started_at,
            }
          : failure
            ? {
                outcome: result,
                http_status: failure.status ?? null,
                retry_after_ms: failure.retryAfterMs ?? 0,
                cycle: active.cycle,
                checkpoint_index: active.checkpoint_index,
                checkpoint_id: active.checkpoint_id,
                checkpoint_outcome: outcome,
                dispatched_at: active.started_at,
              }
            : {
                ...evidence,
                outcome: result,
                http_status: evidence ? 200 : 404,
                cycle: active.cycle,
                checkpoint_index: active.checkpoint_index,
                checkpoint_id: active.checkpoint_id,
                checkpoint_outcome: outcome,
                dispatched_at: active.started_at,
              }

      const nextBankCode =
        outcome === "success" && order.status !== "canceled"
          ? resolveConfirmedBankTrackingCode(attempt.bank_tracking_code, evidence?.bank_tracking_code)
          : null
      await admissions.finishSepGatewayCall(callId, observation, completedAt, {
        follow_up_control: nextState,
        next_check_at: nextCheckAt,
        ...(markFollowUpPassed ? { follow_up_passed_at: completedAt } : {}),
        ...(nextBankCode && nextBankCode !== attempt.bank_tracking_code ? { bank_tracking_code: nextBankCode } : {}),
      })

      if (nextState.outcome === "terminal_unpaid" && !nextState.financial_review) {
        await finalizeSepUnpaidOrderLocked(container, id, orderId, completedAt)
      }
      return
    }

    // Legacy 24-hour schedule branch
    if (state.active?.call_id !== callId || trx !== claimed.trx) return
    if (failure instanceof SepTerminalDeferredError) {
      const hadOperator = Boolean(state.operator)
      const deferUntil = new Date(completedAt.getTime() + Math.max(1_000, failure.retryAfterMs))
      const nextState: LegacySepFollowUpState = {
        ...state,
        active: undefined,
        automatic: state.automatic.filter((slot) => slot.call_id !== callId),
      }
      await admissions.finishSepGatewayCall(
        callId,
        { outcome: "deferred", defer_reason: failure.deferReason, request_not_sent: true, retry_after_ms: failure.retryAfterMs },
        completedAt,
        {
          follow_up_control: nextState,
          next_check_at: hadOperator ? deferUntil : new Date(Math.max(deferUntil.getTime(), automaticFollowUpAt(nextState, due)?.getTime() ?? 0)),
        },
      )
      return
    }
    const result = Date.parse(state.active.expires_at) <= completedAt.getTime() ? "abandoned" : failure?.category ?? interpret(attempt, evidence)
    const hadOperator = Boolean(state.operator)
    const control = finishState(state, callId, result, due)
    const discrepancy = result === "discrepancy"
    if (discrepancy && !control.financial_review) {
      const [audit] = await container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE).listOrderCancellations(
        {
          order_id: orderId,
          status: ["pending", "failed", "completed"],
        },
        { take: 1 },
      )
      control.financial_review = {
        call_id: callId,
        at: completedAt.toISOString(),
        order_id: orderId,
        gateway_transaction_id: trx,
        cancellation_id: audit?.id ?? null,
        cancellation_credit_transaction_id: audit?.store_credit_transaction_id ?? null,
      }
    }
    const order = result === "matching" ? await container.resolve(Modules.ORDER).retrieveOrder(orderId) : null
    if (order?.status === "canceled") delete control.matching_call_id
    const observation =
      result === "abandoned"
        ? { outcome: result }
        : failure
          ? { outcome: result, http_status: failure.status ?? null }
          : { ...evidence, outcome: result, http_status: evidence ? 200 : 404 }
    const nextBankCode =
      result === "matching" && order?.status !== "canceled"
        ? resolveConfirmedBankTrackingCode(attempt.bank_tracking_code, evidence?.bank_tracking_code)
        : null
    await admissions.finishSepGatewayCall(callId, observation, completedAt, {
      follow_up_control: control,
      next_check_at: hadOperator ? null : automaticFollowUpAt(control, due),
      ...(result === "matching" && order?.status !== "canceled" && !attempt.follow_up_passed_at ? { follow_up_passed_at: now } : {}),
      ...(nextBankCode && nextBankCode !== attempt.bank_tracking_code ? { bank_tracking_code: nextBankCode } : {}),
      ...(discrepancy && !attempt.gateway_disputed_at ? { gateway_disputed_at: now } : {}),
    })
  })
}
