import type { MedusaContainer } from "@medusajs/framework/types"
import { MathBN, Modules } from "@medusajs/framework/utils"
import { ORDER_CANCELLATION_MODULE } from "../../modules/order-cancellation"
import type OrderCancellationService from "../../modules/order-cancellation/service"
import { type GatewayEvidence, SepGatewayError } from "../../modules/payment-sep/jibimo-client"
import { SepTerminalDeferredError } from "../../modules/payment-sep/terminal-limiter"
import { checkoutAdmissions } from "../cart/admission"
import { withSepAttempt } from "../cart/start-fixture-sep"
import { withOrderSettlement } from "./shipment-permission"
import {
  automaticFollowUpAt, qualifiesForApproval, readSepFollowUpState, SEP_FOLLOW_UP_TIMEOUT_MS,
  type SepFollowUpState, type SepInquiryResult,
} from "./sep-follow-up-state"

const claimLifetimeMs = SEP_FOLLOW_UP_TIMEOUT_MS + 5_000
type Attempt = Awaited<ReturnType<ReturnType<typeof checkoutAdmissions>["retrieveCheckoutAdmission"]>>
type Inquiry = (trx: string) => Promise<GatewayEvidence | null>

function finishState(state: SepFollowUpState, callId: string, result: SepInquiryResult, due: Date) {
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
  if (!evidence || evidence.trx !== attempt.gateway_transaction_id || !MathBN.eq(evidence.amount, attempt.amount ?? 0) ||
    (evidence.terminal !== null && evidence.terminal !== attempt.gateway_expected_terminal)) return "discrepancy"
  if (evidence.status === 1 && [100, 101].includes(evidence.state)) return "matching"
  // The documented indeterminate Verify state supplies no financial decision.
  if (evidence.state === -6) return "unknown"
  return "discrepancy"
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

  const claimed = await withAttemptAndOrder(async (attempt, _orderId, due, trx) => {
    let control = readSepFollowUpState(attempt.follow_up_control)
    if (control.active) {
      if (Date.parse(control.active.expires_at) > now.getTime()) return
      const staleId = control.active.call_id
      control = finishState(control, staleId, "abandoned", due)
      await admissions.finishSepGatewayCall(staleId, { outcome: "abandoned" }, now, {
        follow_up_control: control, next_check_at: automaticFollowUpAt(control, due),
      })
    }

    // Already verified legacy fixture follow-up results remain readable.
    if (!attempt.follow_up_control && attempt.follow_up_passed_at) return
    const automatic = !control.operator
    const eligibleAt = automatic ? automaticFollowUpAt(control, due)
      : new Date(control.operator!.run_at)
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
    return { call, trx }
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
    // A replacement worker may already have finalized a stale call as abandoned.
    if (state.active?.call_id !== callId || trx !== claimed.trx) return
    if (failure instanceof SepTerminalDeferredError) {
      const hadOperator = Boolean(state.operator)
      const deferUntil = new Date(completedAt.getTime() + Math.max(1_000, failure.retryAfterMs))
      const nextState: SepFollowUpState = {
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
    const result = Date.parse(state.active.expires_at) <= completedAt.getTime()
      ? "abandoned" : failure?.category ?? interpret(attempt, evidence)
    const hadOperator = Boolean(state.operator)
    const control = finishState(state, callId, result, due)
    const discrepancy = result === "discrepancy"
    if (discrepancy && !control.financial_review) {
      const [audit] = await container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE).listOrderCancellations({
        order_id: orderId, status: ["pending", "failed", "completed"],
      }, { take: 1 })
      control.financial_review = {
        call_id: callId, at: completedAt.toISOString(), order_id: orderId, gateway_transaction_id: trx,
        cancellation_id: audit?.id ?? null,
        cancellation_credit_transaction_id: audit?.store_credit_transaction_id ?? null,
      }
    }
    const order = result === "matching" ? await container.resolve(Modules.ORDER).retrieveOrder(orderId) : null
    if (order?.status === "canceled") delete control.matching_call_id
    const observation = result === "abandoned" ? { outcome: result } :
      failure ? { outcome: result, http_status: failure.status ?? null } :
      { ...evidence, outcome: result, http_status: evidence ? 200 : 404 }
    await admissions.finishSepGatewayCall(callId, observation, completedAt, {
      follow_up_control: control, next_check_at: hadOperator ? null : automaticFollowUpAt(control, due),
      ...(result === "matching" && order?.status !== "canceled" && !attempt.follow_up_passed_at ? { follow_up_passed_at: now } : {}),
      ...(discrepancy && !attempt.gateway_disputed_at ? { gateway_disputed_at: now } : {}),
    })
  })
}
