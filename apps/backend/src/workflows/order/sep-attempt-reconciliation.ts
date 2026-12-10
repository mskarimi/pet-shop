import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN, MedusaError, Modules } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"
import { z } from "zod"
import { recoverSettlementCredit } from "../../modules/order-cancellation/settlement-credit"
import { withCustomerWallet } from "../../modules/wallet-top-up/wallet-lock"
import { classifySepCapture, SEP_PROVIDER_ID } from "../../modules/payment-sep/capture-state"
import { checkoutAdmissions } from "../cart/admission"
import { withSepAttempt } from "../cart/start-fixture-sep"
import { isSepEvidenceOperator } from "./sep-operator-evidence"
import { withOrderSettlement } from "./shipment-permission"

type Attempt = Awaited<ReturnType<ReturnType<typeof checkoutAdmissions>["retrieveCheckoutAdmission"]>>

export const sepAttemptReconciliationInput = z.object({
  action: z.enum(["reconcile_unapplied_payment", "reconcile_incomplete_capture"]),
  reason: z.string().trim().min(1).max(500),
}).strict()

type Input = z.infer<typeof sepAttemptReconciliationInput>
const checkSchema = sepAttemptReconciliationInput.extend({
  actor_id: z.string(),
  at: z.string(),
  outcome: z.enum(["held", "matched"]),
  references: z.record(z.string(), z.string()),
})
type Check = z.infer<typeof checkSchema>

function readChecks(attempt: Attempt) {
  const entries = attempt.operator_evidence?.attempt_settlement_checks
  return Array.isArray(entries) ? entries.flatMap((entry) => {
    const parsed = checkSchema.safeParse(entry)
    return parsed.success ? [parsed.data] : []
  }) : []
}

async function getSepAttempt(container: MedusaContainer, id: string, actorId: string) {
  if (!isSepEvidenceOperator(actorId)) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "SEP evidence permission required.")
  }
  const attempt = await checkoutAdmissions(container).retrieveCheckoutAdmission(id)
  if (attempt.method !== "sep") throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP attempt not found.")
  return attempt
}

export async function readSepAttemptReconciliation(container: MedusaContainer, id: string, actorId: string) {
  const attempt = await getSepAttempt(container, id, actorId)
  return { attempt_id: attempt.id, checks: readChecks(attempt) }
}

function verifiedAmount(attempt: Attempt) {
  const amount = MathBN.convert(attempt.amount ?? 0).toNumber()
  if (!attempt.active || !["verified", "review"].includes(attempt.status) ||
    !attempt.gateway_transaction_id || !attempt.verified_at || attempt.gateway_disputed_at ||
    attempt.currency_code !== "irr" || !Number.isSafeInteger(amount) || amount <= 0 ||
    !MathBN.eq(attempt.verified_amount ?? 0, amount)) return null

  const evidence = attempt.gateway_evidence
  if ((attempt.gateway_expected_terminal || evidence) && (
    !evidence || (evidence.operation !== "verify" && evidence.operation !== "inquire") ||
    evidence.http_status !== 200 || evidence.status !== 1 ||
    (evidence.state !== 100 && evidence.state !== 101) ||
    evidence.trx !== attempt.gateway_transaction_id || evidence.amount !== amount ||
    (evidence.terminal !== null && evidence.terminal !== attempt.gateway_expected_terminal) ||
    (attempt.gateway_terminal_code !== null && attempt.gateway_terminal_code !== attempt.gateway_expected_terminal)
  )) return null
  return amount
}

async function findUnappliedCredit(container: MedusaContainer, attempt: Attempt, amount: number) {
  if (!attempt.wallet_account_id || attempt.payment_id || attempt.order_id ||
    !attempt.payment_collection_id || !attempt.payment_session_id) return null

  const collection = await container.resolve(Modules.PAYMENT).retrievePaymentCollection(attempt.payment_collection_id, {
    relations: ["payments", "payments.payment_session"],
  })
  if (collection.payments?.some((payment) => payment.data?.sep_attempt_id === attempt.id ||
    payment.payment_session?.id === attempt.payment_session_id ||
    (payment.provider_id === SEP_PROVIDER_ID && (!payment.payment_session?.id || !payment.data?.sep_attempt_id)))) return null

  const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
  // The ledger's unique settlement reference links back to the attempt and its verified transaction.
  const entry = await recoverSettlementCredit(storeCredit, {
    account_id: attempt.wallet_account_id, customer_id: attempt.customer_id, currency_code: attempt.currency_code,
    amount, reference: "sep_unapplied_payment", reference_id: attempt.id,
  })
  if (!entry || (attempt.wallet_credit_transaction_id && attempt.wallet_credit_transaction_id !== entry.id)) return null
  return { wallet_account_id: attempt.wallet_account_id, ledger_reference_id: attempt.id, ledger_transaction_id: entry.id }
}

async function findCompleteCapture(container: MedusaContainer, attempt: Attempt, amount: number) {
  const { order_id: orderId, payment_session_id: sessionId, payment_collection_id: collectionId } = attempt
  if (!orderId || !sessionId || !collectionId || attempt.wallet_account_id || attempt.wallet_credit_transaction_id) return null

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({
    entity: "order_cart", filters: { cart_id: attempt.cart_id }, fields: ["order_id"], pagination: { take: 2 },
  })
  if (links.length !== 1 || links[0].order_id !== orderId) return null
  const { data: [order] } = await query.graph({
    entity: "order", filters: { id: orderId },
    fields: ["id", "status", "customer_id", "currency_code", "total", "payment_collections.id", "transactions.*"],
  })
  if (!order || order.status === "canceled" || order.customer_id !== attempt.customer_id ||
    order.currency_code !== attempt.currency_code || !MathBN.eq(order.total ?? 0, amount) ||
    order.payment_collections?.length !== 1 || order.payment_collections[0]?.id !== collectionId) return null

  const collection = await container.resolve(Modules.PAYMENT).retrievePaymentCollection(collectionId, {
    relations: ["payments", "payments.payment_session", "payments.captures", "payments.captures.payment", "payments.refunds"],
  })
  if (collection.currency_code !== attempt.currency_code || !MathBN.eq(collection.amount, amount)) return null
  const capture = classifySepCapture(collection.payments ?? [], { collectionId, sessionId, amount })
  const [payment] = collection.payments ?? []
  if (capture.state !== "captured" || !capture.capture.id ||
    (attempt.payment_id && attempt.payment_id !== payment.id) ||
    payment.data?.sep_attempt_id !== attempt.id || payment.refunds?.length) return null

  const accounting = order.transactions ?? []
  const [entry] = accounting
  if (accounting.length !== 1 || !entry?.id || entry.reference !== "capture" || entry.reference_id !== capture.capture.id ||
    entry.currency_code !== attempt.currency_code || !MathBN.eq(entry.amount, amount)) return null
  return { payment_id: payment.id, capture_id: capture.capture.id, order_transaction_id: entry.id }
}

export async function recordSepAttemptReconciliation(container: MedusaContainer, id: string, actorId: string, input: Input) {
  const matched = await withSepAttempt(container, id, async () => {
    const attempt = await getSepAttempt(container, id, actorId)
    const checkEvidence = async () => {
      const amount = verifiedAmount(attempt)
      const evidence = amount === null ? null : await (
        input.action === "reconcile_unapplied_payment"
          ? findUnappliedCredit(container, attempt, amount)
          : findCompleteCapture(container, attempt, amount)
      ).catch((error: unknown) => {
        if (error instanceof MedusaError &&
          (error.type === MedusaError.Types.NOT_FOUND || error.type === MedusaError.Types.CONFLICT)) return null
        throw error
      })
      const references: Check["references"] = {
        attempt_id: id,
        ...(attempt.gateway_transaction_id && { gateway_transaction_id: attempt.gateway_transaction_id }),
        ...(attempt.verified_at && { verified_at: attempt.verified_at.toISOString() }),
        ...(typeof attempt.gateway_evidence?.observed_at === "string" && {
          gateway_observed_at: attempt.gateway_evidence.observed_at,
        }),
        ...(attempt.payment_collection_id && { payment_collection_id: attempt.payment_collection_id }),
        ...(attempt.payment_session_id && { payment_session_id: attempt.payment_session_id }),
        ...(attempt.order_id && { order_id: attempt.order_id }),
        ...(attempt.payment_id && { payment_id: attempt.payment_id }),
        ...(attempt.wallet_account_id && { wallet_account_id: attempt.wallet_account_id }),
        ...(attempt.wallet_credit_transaction_id && { recorded_wallet_transaction_id: attempt.wallet_credit_transaction_id }),
        ...evidence,
      }
      const outcome = evidence ? "matched" : "held"
      const replay = readChecks(attempt).some((entry) => entry.action === input.action &&
        entry.actor_id === actorId && entry.reason === input.reason && entry.outcome === outcome &&
        Object.keys(entry.references).length === Object.keys(references).length &&
        Object.entries(references).every(([key, value]) => entry.references[key] === value))
      if (!replay) {
        const previous = attempt.operator_evidence
        const entries = previous?.attempt_settlement_checks
        const check: Check = { ...input, actor_id: actorId, at: new Date().toISOString(), outcome, references }
        // The audit is the only write. Operational status and all financial records remain independent.
        await checkoutAdmissions(container).updateCheckoutAdmissions({
          id, operator_evidence: { ...previous, attempt_settlement_checks: [...(Array.isArray(entries) ? entries : []), check] },
        })
      }
      return Boolean(evidence)
    }
    if (attempt.order_id) return withOrderSettlement(container, attempt.order_id, checkEvidence)
    if (attempt.wallet_account_id) return withCustomerWallet(container, attempt.customer_id, attempt.currency_code, checkEvidence)
    return checkEvidence()
  })
  if (!matched) throw new MedusaError(MedusaError.Types.CONFLICT, "Matching settlement evidence is required.")
}
