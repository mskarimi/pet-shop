import { claimSepPayableLink } from "../claim-sep-payable-link"
import { sepIssuanceTiming } from "../../modules/payment-sep/reconciliation-timing"
import { randomUUID } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN, MedusaError, Modules } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { createPaymentCollectionForCartWorkflow, createPaymentSessionsWorkflow } from "@medusajs/medusa/core-flows"

import {
  formatSepAmountOutOfRangeMessage,
  isValidSepAmount,
  SEP_AMOUNT_OUT_OF_RANGE_CODE,
  sepCheckoutAmountBounds,
} from "../../modules/payment-sep/amount-policy"
import { SEP_PROVIDER_ID } from "../../modules/payment-sep/capture-state"
import { fixtureGateway, fixturePaymentLink, fixtureSepEnabled, newFixtureSepPaymentsEnabled } from "../../modules/payment-sep/fixture-gateway"
import { recordSepGatewayEvidence } from "../../modules/payment-sep/gateway-evidence"
import { isDefinitiveSepIssuanceFailure } from "../../modules/payment-sep/issuance-policy"
import { readSepReconciliationState } from "../../modules/payment-sep/reconciliation-policy"
import { jibimoClient, liveSepConfig, liveSepEnabled, SepGatewayError } from "../../modules/payment-sep/jibimo-client"
import { resolveSepTerminalLimiter } from "../../modules/payment-sep/terminal-limiter"
import { activeCheckoutForMutation, canRetrySepLinkRequest, checkoutAdmissions, checkoutOwner, paymentInProgress, withCartAdmission } from "./admission"
import { buildQuoteConflictPayload, type CartQuoteConflictPayload, QUOTE_REVISION_REQUIRED_MESSAGE, repriceCartUnderAdmissionLock } from "./cart-quote"
import { ensureCheckoutEmail } from "./checkout-email"
import { readCompletedCheckout } from "./completed-checkout"
import { loadSepCart, matchesPurchaseSnapshot, sepPurchaseSnapshot } from "./sep-purchase"

export function withSepAttempt<T>(container: MedusaContainer, attemptId: string, operation: () => Promise<T>) {
  return container.resolve(Modules.LOCKING).execute(`sep-attempt:${attemptId}`, operation, { timeout: 30 })
}

export async function bindSepSession(container: MedusaContainer, attemptId: string) {
  const admissions = checkoutAdmissions(container)
  const attempt = await admissions.retrieveCheckoutAdmission(attemptId)
  const cart = await loadSepCart(container, attempt.cart_id)
  if (!attempt.active || !["reserved", "verified"].includes(attempt.status) || !attempt.gateway_transaction_id ||
    !cart || cart.completed_at || cart.customer_id !== attempt.customer_id ||
    !matchesPurchaseSnapshot(cart, attempt.purchase_snapshot)) return false

  if (attempt.payment_collection_id && cart.payment_collection?.id !== attempt.payment_collection_id) return false
  const collectionId = cart.payment_collection?.id ?? (
    await createPaymentCollectionForCartWorkflow(container).run({ input: { cart_id: cart.id } })
  ).result.id
  if (attempt.payment_collection_id !== collectionId) {
    await admissions.updateCheckoutAdmissions({ id: attemptId, payment_collection_id: collectionId })
  }

  const payment = container.resolve(Modules.PAYMENT)
  const collection = await payment.retrievePaymentCollection(collectionId, { relations: ["payment_sessions"] })
  const sessions = collection.payment_sessions ?? []
  const [existing] = sessions
  if (attempt.payment_session_id) {
    return sessions.length === 1 && existing.id === attempt.payment_session_id &&
      existing.provider_id === SEP_PROVIDER_ID && existing.data?.sep_attempt_id === attemptId &&
      existing.currency_code === "irr" && MathBN.eq(existing.amount, attempt.amount ?? 0)
  }
  // A session can commit before the attempt records its ID. Recover that
  // exact session, or hold if the collection contains an inconsistent one.
  const existingSep = sessions.filter((session) => session.provider_id === SEP_PROVIDER_ID)
  const ownedSession = existingSep.length === 1 && existingSep[0].data?.sep_attempt_id === attemptId ? existingSep[0] : null
  if (ownedSession && (sessions.length !== 1 || ownedSession.currency_code !== "irr" ||
    !MathBN.eq(ownedSession.amount, attempt.amount ?? 0))) return false
  if (!ownedSession && existingSep.length) {
    if (sessions.length !== 1) return false
    const [closed] = await admissions.listCheckoutAdmissions({
      cart_id: cart.id, customer_id: attempt.customer_id, method: "sep", payment_collection_id: collectionId,
      payment_session_id: existing.id, active: false, status: "released",
    }, { take: 1 })
    if (!closed || existing.data?.sep_attempt_id !== closed.id || closed.verified_at ||
      closed.gateway_disputed_at || closed.gateway_evidence?.trx !== closed.gateway_transaction_id) return false
    const closure = closed.gateway_evidence
    const closedState = readSepReconciliationState(closed.reconciliation_state)
    const expiredUnpaid = closure?.operation === "inquire" && closure.status === 0 && closure.state === 0 &&
      (closure.expired_unpaid === true || closed.original_resolution?.expired_unpaid === true)
    const confirmedClosure = closure?.original_request_closed === true && closure.no_outstanding_payment === true
    const policyUnpaidClosure =
      ["canceled", "verify_expired", "expired_unpaid", "reversed_unpaid", "bank_error_unpaid", "unpaid"].includes(
        closedState.terminal_outcome ?? "",
      ) ||
      (closure?.status === 0 && [-3, -7, 102].includes(Number(closure?.state))) ||
      closure?.bank_error_unpaid === true
    if (!expiredUnpaid && !confirmedClosure && !policyUnpaidClosure) return false
  }
  const session = ownedSession ?? (await checkoutOwner.run({ id: attemptId, method: "sep" }, () =>
    createPaymentSessionsWorkflow(container).run({
      input: { payment_collection_id: collectionId, provider_id: SEP_PROVIDER_ID },
    }),
  )).result
  if (session.data?.sep_attempt_id !== attemptId || session.currency_code !== "irr" ||
    !MathBN.eq(session.amount, attempt.amount ?? 0)) return false

  await admissions.updateCheckoutAdmissions({ id: attemptId, payment_session_id: session.id })
  return true
}

type SepInitiation = {
  status: "completed" | "pending" | "ready" | "quote_changed" | "issuance_failed"
  result_id: string | null
  payment_url: string | null
  checkout_outcome?: Awaited<ReturnType<typeof readCompletedCheckout>>
  quote_conflict?: CartQuoteConflictPayload
}

type StartSepInput = {
  cart_id: string
  customer_id: string
  quote_revision?: string
  cart_fields?: string[]
}

const startFixtureSep = createStep("start-fixture-sep-step", async (input: StartSepInput, { container }) => {
  const fixture = fixtureSepEnabled()
  if (!fixture && !liveSepEnabled()) throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP is unavailable")
  const live = fixture ? null : liveSepConfig()
  const admit = fixture ? newFixtureSepPaymentsEnabled() :
    process.env.SEP_LIVE_ADMISSION === "true" && process.env.SEP_ADMISSION_PAUSED !== "true"
  const admissions = checkoutAdmissions(container)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const reservation = await withCartAdmission(container, input.cart_id, async () => {
    let cart = await loadSepCart(container, input.cart_id)
    if (!cart || cart.customer_id !== input.customer_id) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "سبد خرید یافت نشد.")
    }
    const { data: orders } = await query.graph({
      entity: "order_cart", fields: ["order_id"], filters: { cart_id: cart.id },
    })
    const existing = await activeCheckoutForMutation(container, cart.id)
    if (cart.completed_at || orders.length) {
      const outcome = await readCompletedCheckout(container, {
        cart_id: cart.id, customer_id: input.customer_id, order_id: orders[0]?.order_id ?? null,
        currency_code: cart.currency_code,
      })
      return { completed: true as const, outcome }
    }
    if (existing) {
      if (existing.method !== "sep" || existing.customer_id !== input.customer_id) throw paymentInProgress()
      return { completed: false as const, conflict: false as const, attempt: existing }
    }
    if (!admit) throw paymentInProgress()
    const quoteRevision = input.quote_revision?.trim()
    if (!quoteRevision) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, QUOTE_REVISION_REQUIRED_MESSAGE, "quote_revision_required")
    }
    if (cart.currency_code !== "irr" || !cart.shipping_address?.country_code || !cart.shipping_methods.length ||
      !cart.items.length || cart.credit_lines?.length) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "سبد خرید برای پرداخت سپ آماده نیست.")
    }
    const { data: regions } = await query.graph({
      entity: "region", fields: ["id", "payment_providers.id"], filters: { id: cart.region_id },
    })
    if (!regions[0]?.payment_providers?.some((provider: { id: string } | null) => provider?.id === SEP_PROVIDER_ID)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "پرداخت سپ برای این منطقه فعال نیست.")
    }
    if (!cart.email && await ensureCheckoutEmail(container, query, cart, input.customer_id)) {
      cart = await loadSepCart(container, input.cart_id)
      if (!cart?.email) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "اطلاعات تماس سبد خرید ثبت نشد.")
    }
    const reprice = await repriceCartUnderAdmissionLock(container, cart.id)
    cart = await loadSepCart(container, input.cart_id)
    if (!cart) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "سبد خرید یافت نشد.")
    }
    if (reprice.quote_revision !== quoteRevision) {
      const quote_conflict = await buildQuoteConflictPayload(container, {
        cartId: cart.id,
        reprice,
        cartFields: input.cart_fields,
      })
      return { completed: false as const, conflict: true as const, quote_conflict }
    }
    if (cart.currency_code !== "irr" ||
      !cart.shipping_address?.country_code || !cart.shipping_methods.length ||
      !cart.items.length || cart.credit_lines?.length) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "سبد خرید برای پرداخت سپ آماده نیست.")
    }
    const amount = MathBN.convert(cart.total).toNumber()
    const sepBounds = sepCheckoutAmountBounds()
    if (!Number.isSafeInteger(amount) || !MathBN.eq(cart.total, amount) || !isValidSepAmount(amount, sepBounds)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        formatSepAmountOutOfRangeMessage(sepBounds, "checkout"),
        SEP_AMOUNT_OUT_OF_RANGE_CODE,
      )
    }
    const attempt = await admissions.createCheckoutAdmissions({
      cart_id: cart.id, customer_id: input.customer_id, method: "sep",
      status: "reserved", currency_code: "irr", store_tracking_code: randomUUID(), amount, purchase_snapshot: sepPurchaseSnapshot(cart),
      next_check_at: new Date(), gateway_expected_terminal: live?.terminal ?? null,
    })
    return { completed: false as const, conflict: false as const, attempt }
  })

  if (reservation.completed) {
    return new StepResponse<SepInitiation>({
      status: "completed", result_id: reservation.outcome.result_id, payment_url: null,
      checkout_outcome: reservation.outcome,
    })
  }

  if (reservation.conflict) {
    return new StepResponse<SepInitiation>({
      status: "quote_changed", result_id: null, payment_url: null,
      quote_conflict: reservation.quote_conflict,
    })
  }

  const id = reservation.attempt.id
  return withSepAttempt(container, id, async () => {
    const pending = (resultId: string | null = id) =>
      new StepResponse<SepInitiation>({ status: "pending", result_id: resultId, payment_url: null })
    const issuanceFailed = () =>
      new StepResponse<SepInitiation>({ status: "issuance_failed", result_id: null, payment_url: null })
    const attempt = await admissions.retrieveCheckoutAdmission(id)
    if (attempt.status === "released" && canRetrySepLinkRequest(attempt.gateway_evidence ?? {})) {
      return issuanceFailed()
    }
    if (!attempt.active || attempt.status !== "reserved") return pending()
    const cart = await loadSepCart(container, attempt.cart_id)
    if (!cart || cart.completed_at || !matchesPurchaseSnapshot(cart, attempt.purchase_snapshot)) return pending()
    if (fixture !== !attempt.gateway_expected_terminal) return pending()
    let freshLink = false
    if (live && !attempt.gateway_transaction_id) {
      if (!admit || attempt.gateway_request_started_at || attempt.gateway_expected_terminal !== live.terminal) return pending()
      const startedAt = new Date()
      await admissions.updateCheckoutAdmissions({ id, gateway_request_started_at: startedAt })
      let transaction
      try {
        transaction = await jibimoClient(live, fetch, resolveSepTerminalLimiter(container)).request(
          MathBN.convert(attempt.amount ?? 0).toNumber(),
          { priority: "request", purpose: "checkout", deadlineAt: startedAt },
        )
      } catch (error) {
        const gatewayError = error instanceof SepGatewayError ? error : null
        const observation = {
          operation: "request",
          requested_at: startedAt.toISOString(),
          observed_at: new Date().toISOString(),
          outcome: gatewayError?.outcome ?? "unknown",
          http_status: gatewayError?.status ?? null,
          failure_category: gatewayError?.category ?? "unknown",
          request_not_sent: gatewayError?.requestNotSent ?? false,
          ...(gatewayError?.errors ? { errors: gatewayError.errors } : {}),
        }
        // The gateway link is persisted before any redirect can be returned.
        // On this path the request finished without a link the customer can use.
        container.resolve(ContainerRegistrationKeys.LOGGER).warn(
          `SEP link creation failed ${JSON.stringify({ attempt_id: id, ...observation })}`,
        )
        const retryable = isDefinitiveSepIssuanceFailure(gatewayError) || canRetrySepLinkRequest(observation)
        await admissions.updateCheckoutAdmissions({
          id, status: retryable ? "released" : "review",
          ...(retryable ? { active: false } : {}),
          next_check_at: null,
          gateway_evidence: recordSepGatewayEvidence(attempt.gateway_evidence, observation),
        })
        // An unpublished failure stays on checkout. Only a held attempt needs a result page.
        return retryable ? issuanceFailed() : pending(id)
      }
      freshLink = true
      try {
        await claimSepPayableLink(container, {
          namespace: "live",
          gateway_transaction_id: transaction.trx,
          payable_link: transaction.link,
          purpose: "checkout",
          attempt_id: id,
        })
      } catch {
        await admissions.updateCheckoutAdmissions({
          id,
          status: "review",
          next_check_at: null,
          gateway_evidence: recordSepGatewayEvidence(attempt.gateway_evidence, {
            operation: "request",
            outcome: "conflict",
            trx: transaction.trx,
            observed_at: new Date().toISOString(),
          }),
        })
        return pending()
      }
      await admissions.updateCheckoutAdmissions({
        id, gateway_transaction_id: transaction.trx, gateway_link: transaction.link,
        ...sepIssuanceTiming(new Date()),
        gateway_evidence: recordSepGatewayEvidence(attempt.gateway_evidence, {
          operation: "request", state: 0, http_status: 200, trx: transaction.trx,
          amount: MathBN.convert(attempt.amount ?? 0).toNumber(),
          requested_at: startedAt.toISOString(), observed_at: new Date().toISOString(),
        }),
      })
    } else if (fixture && !attempt.gateway_transaction_id) {
      const gateway = fixtureGateway(admissions)
      let transaction = await gateway.findByAttempt(id)
      if (!transaction && !attempt.gateway_request_started_at && newFixtureSepPaymentsEnabled()) {
        await admissions.updateCheckoutAdmissions({ id, gateway_request_started_at: new Date() })
        try {
          transaction = await gateway.request(id, MathBN.convert(attempt.amount ?? 0).toNumber())
        } catch (error) {
          const gatewayError = error instanceof SepGatewayError ? error : null
          if (isDefinitiveSepIssuanceFailure(gatewayError)) {
            const observation = {
              operation: "request",
              observed_at: new Date().toISOString(),
              outcome: gatewayError?.outcome ?? "unknown",
              http_status: gatewayError?.status ?? null,
              failure_category: gatewayError?.category ?? "unknown",
              request_not_sent: gatewayError?.requestNotSent ?? false,
            }
            await admissions.updateCheckoutAdmissions({
              id,
              status: "released",
              active: false,
              next_check_at: null,
              gateway_evidence: recordSepGatewayEvidence(attempt.gateway_evidence, observation),
            })
            return issuanceFailed()
          }
          return pending()
        }
      }
      if (!transaction || !MathBN.eq(transaction.amount, attempt.amount ?? 0)) return pending()
      try {
        await claimSepPayableLink(container, {
          namespace: "fixture",
          gateway_transaction_id: transaction.id,
          payable_link: fixturePaymentLink(transaction.id),
          purpose: "checkout",
          attempt_id: id,
        })
      } catch {
        await admissions.updateCheckoutAdmissions({ id, status: "review", next_check_at: null })
        return pending()
      }
      freshLink = true
      await admissions.updateCheckoutAdmissions({
        id, gateway_transaction_id: transaction.id, gateway_link: fixturePaymentLink(transaction.id),
        ...sepIssuanceTiming(new Date()),
      })
    }
    if (!await withCartAdmission(container, attempt.cart_id, () => bindSepSession(container, id))) return pending()
    const bound = await admissions.retrieveCheckoutAdmission(id)
    if (!bound.gateway_transaction_id || !bound.gateway_link) return pending()
    if (!freshLink) return pending()
    return new StepResponse<SepInitiation>({ status: "ready", result_id: id, payment_url: bound.gateway_link })
  })
})

export const startSepWorkflow = createWorkflow("start-fixture-sep", (input: StartSepInput) =>
  new WorkflowResponse(startFixtureSep(input)),
)
