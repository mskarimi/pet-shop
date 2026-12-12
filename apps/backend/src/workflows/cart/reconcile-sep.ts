import type { MedusaContainer } from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"
import type { GatewayEvidence } from "../../modules/payment-sep/jibimo-client"
import { SepGatewayError } from "../../modules/payment-sep/jibimo-client"
import { checkoutAdmissions, withCartAdmission } from "./admission"
import { completeVerifiedSepWorkflow } from "./complete-verified-sep"
import { bindSepSession, withSepAttempt } from "./start-fixture-sep"

export const SEP_RETRY_LIMIT = 20
const localRetryLimit = 5
const retryMs = 60_000
const followUpMs = 24 * 60 * 60_000
type Attempt = Awaited<ReturnType<ReturnType<typeof checkoutAdmissions>["retrieveCheckoutAdmission"]>>
type Observation = GatewayEvidence & {
  paid_at?: Date | null
  original_request_closed?: boolean
  no_outstanding_payment?: boolean
}

export type SepReconciliationAdapter = {
  inquire: (attempt: Attempt) => Promise<Observation | null>
  verify: (trx: string, requestedAt: Date) => Promise<Observation | null>
  link?: (trx: string) => string
}

export async function signalSep(container: MedusaContainer, trx: string, fixture: boolean, now = new Date()) {
  const admissions = checkoutAdmissions(container)
  const claim = await admissions.findSepTransactionClaim(fixture ? "fixture" : "live", trx)
  if (claim && claim.purpose !== "checkout") return null
  const [match] = await admissions.listCheckoutAdmissions({ method: "sep", gateway_transaction_id: trx }, { take: 1 })
  if (!match || fixture !== !match.gateway_expected_terminal) return null
  if (claim && claim.attempt_id !== match.id) return null
  return withSepAttempt(container, match.id, async () => {
    const attempt = await admissions.retrieveCheckoutAdmission(match.id)
    if (attempt.active && attempt.status === "reserved" && !attempt.gateway_disputed_at) {
      // A routine poll can be promoted once. An exhausted unpaid link gets
      // one extra callback-driven check even if it already received a signal.
      const exhaustedUnpaid = attempt.gateway_retry_count === SEP_RETRY_LIMIT &&
        attempt.unpaid_poll_observed && attempt.next_check_at === null
      if (!attempt.callback_received_at || exhaustedUnpaid) {
        const canEnqueue = exhaustedUnpaid || attempt.gateway_retry_count === 0 || attempt.gateway_evidence?.state === 0
        await admissions.updateCheckoutAdmissions({
          id: attempt.id, callback_received_at: attempt.callback_received_at ?? now,
          ...(canEnqueue ? { next_check_at: now } : {}),
        })
      }
    }
    return attempt.id
  })
}

export async function reconcileSepPayment(
  container: MedusaContainer, id: string, now: Date, adapter: SepReconciliationAdapter,
) {
  const admissions = checkoutAdmissions(container)
  const next = new Date(now.getTime() + retryMs)
  const resume = await withSepAttempt(container, id, async () => {
    const attempt = await admissions.retrieveCheckoutAdmission(id)
    if (attempt.method !== "sep" || !attempt.active || attempt.gateway_disputed_at ||
      !attempt.next_check_at || attempt.next_check_at > now) return false
    if (attempt.status === "verified") return !attempt.local_recovery_held
    if (attempt.status !== "reserved") return false
    if (!attempt.gateway_transaction_id && !adapter.link) {
      // There is no merchant-confirmed lookup for an original request without trx.
      if (attempt.gateway_request_started_at) {
        await admissions.updateCheckoutAdmissions({ id, status: "review", next_check_at: null })
      }
      return false
    }
    if (!attempt.gateway_transaction_id && !attempt.gateway_request_started_at) return false

    const retry = attempt.gateway_retry_count + 1
    const callbackAfterExhaustion = retry === SEP_RETRY_LIMIT + 1 &&
      attempt.callback_received_at && attempt.unpaid_poll_observed
    for (const abandoned of await admissions.listSepGatewayCalls({ attempt_id: id, completed_at: null })) {
      await admissions.finishSepGatewayCall(abandoned.id, { outcome: "abandoned" }, now, {}, false)
    }
    if (retry > SEP_RETRY_LIMIT && !callbackAfterExhaustion) {
      await admissions.updateCheckoutAdmissions({
        id, next_check_at: null, ...(attempt.unpaid_poll_observed ? {} : { status: "review" }),
      })
      return false
    }

    const processingStarted = Date.now()
    const clock = () => new Date(now.getTime() + Math.max(0, Date.now() - processingStarted))
    async function observe(operation: "verify" | "inquire", trx?: string) {
      // Keep call times distinct while allowing the fixture runner to inject its clock.
      const requestedAt = operation === "inquire" ? now : clock()
      const call = await admissions.startSepGatewayCall(
        { attempt_id: id, operation, requested_at: requestedAt },
        { next_check_at: next, gateway_retry_count: operation === "inquire" ? retry : retry + 1 },
      )
      let observation: Observation | null
      try {
        observation = operation === "verify" && trx ? await adapter.verify(trx, requestedAt) : await adapter.inquire(attempt)
      } catch (error) {
        await admissions.finishSepGatewayCall(call.id, {
          outcome: error instanceof SepGatewayError ? error.category : "unknown",
          http_status: error instanceof SepGatewayError ? error.status ?? null : null,
        }, clock())
        return { verify: null, resume: false }
      }
      const observedAt = clock()
      if (!observation) {
        await admissions.finishSepGatewayCall(call.id, { outcome: "missing" }, observedAt)
        return { verify: null, resume: false }
      }
      const { paid_at, ...evidence } = observation
      const matches = (!trx || evidence.trx === trx) && MathBN.eq(evidence.amount, attempt.amount ?? 0) &&
        (evidence.terminal === null || evidence.terminal === attempt.gateway_expected_terminal)
      const confirmed = matches && evidence.status === 1 && [100, 101].includes(evidence.state)
      const release = matches && evidence.original_request_closed === true && evidence.no_outstanding_payment === true
      const dispute = !matches || [102, -7, -4, -3].includes(evidence.state)
      const unpaid = matches && evidence.state === 0 && !release
      // Only a trusted payment timestamp can authorize initial Verify. Live
      // state 99 remains held until SEP-01 establishes that timing contract.
      const verify = matches && evidence.state === 99 && operation === "inquire" && paid_at &&
        paid_at <= observedAt && observedAt.getTime() - paid_at.getTime() < 30 * 60_000 ? evidence.trx : null
      const hold = dispute || (evidence.state === 99 && !verify)
      const link = !attempt.gateway_transaction_id && adapter.link ? adapter.link(evidence.trx) : null
      let claimedRecovery = false
      if (link && matches) {
        try {
          await admissions.claimSepTransaction({
            namespace: attempt.gateway_expected_terminal ? "live" : "fixture",
            gateway_transaction_id: evidence.trx,
            purpose: "checkout",
            attempt_id: id,
          })
          claimedRecovery = true
        } catch {
          // Cross-purpose or duplicate claim conflict; hold without binding trx.
        }
      }

      await admissions.finishSepGatewayCall(call.id, {
        ...evidence, http_status: 200, outcome: "response", paid_at: paid_at?.toISOString() ?? null,
      }, observedAt, {
        ...(claimedRecovery && link ? { gateway_transaction_id: evidence.trx, gateway_link: link } : {}),
        ...(link && matches && !claimedRecovery ? { status: "review", next_check_at: null, gateway_disputed_at: now } :
          release ? { status: "released", active: false, next_check_at: null } :
          confirmed ? {
            status: "verified", verified_at: observedAt, verified_amount: evidence.amount,
            gateway_terminal_code: evidence.terminal, bank_tracking_code: evidence.bank_tracking_code ?? null,
            follow_up_due_at: new Date(observedAt.getTime() + followUpMs),
            next_check_at: observedAt, confirms_payment: true,
          } : hold ? { status: "review", next_check_at: null, ...(dispute ? { gateway_disputed_at: now } : {}) } :
            unpaid ? { unpaid_poll_observed: true, ...(retry >= SEP_RETRY_LIMIT ? { next_check_at: null } : {}) } : {}),
      })
      return { verify, resume: confirmed }
    }

    const inquiry = await observe("inquire", attempt.gateway_transaction_id ?? undefined)
    if (inquiry.verify) return (await observe("verify", inquiry.verify)).resume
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
