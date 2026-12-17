import { MedusaError, MathBN, Modules } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService, ModuleAccountTransaction } from "@medusajs/loyalty-plugin/types"
import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { cancelOrdersStep, updateOrdersStep } from "@medusajs/medusa/core-flows"

import { ORDER_CANCELLATION_MODULE } from "../../modules/order-cancellation"
import type OrderCancellationService from "../../modules/order-cancellation/service"
import { creditSettlementOnce, recoverSettlementCredit } from "../wallet/settlement-credit"
import { withCustomerWallet } from "../wallet/wallet-lock"
import { classifySepCapture, SEP_PROVIDER_ID } from "../../modules/payment-sep/capture-state"
import { JIBIMO_PAYMENT_PROVIDER_ID } from "../../modules/payment-jibimo/utils"
import { checkoutAdmissions } from "../cart/admission"
import type { MedusaContainer } from "@medusajs/framework/types"

type Input = {
  order_id: string
  customer_id?: string
  reason?: string
  actor_type?: "customer" | "admin"
  actor_id?: string
  require_sep?: boolean
  require_reason_on_new?: boolean
}
type PaymentSource = "store_credit" | "jibimo" | "sep" | "mixed" | "unknown"

type AdminSepCancellationState =
  | "eligible"
  | "recoverable"
  | "completed"
  | "requires_review"
  | "unavailable"

export type AdminSepCancellationDestination = {
  settlement_type: "store_credit"
  customer_id: string | null
  customer_email: string | null
  customer_name: string | null
  store_credit_account_id: string | null
  currency_code: "irr"
}

export type AdminSepCancellationAuditSummary = {
  id: string
  status: string
  reason: string | null
  initiated_by_actor_type: string | null
  initiated_by_actor_id: string | null
  ledger_reference_id: string | null
}

export type AdminSepCancellationEligibility = {
  order_id: string
  display_id: number | null
  sep: boolean
  state: AdminSepCancellationState
  can_cancel: boolean
  can_resume: boolean
  read_only: boolean
  reason_code: string | null
  reason: string | null
  refund: { settlement_type: "store_credit"; amount: number; currency_code: string } | null
  destination: AdminSepCancellationDestination | null
  store_credit: { account_id: string; transaction_id: string } | null
  audit: AdminSepCancellationAuditSummary | null
}

type Output = {
  order_id: string
  status: "completed"
  already_processed: boolean
  recovered?: boolean
  payment_source: PaymentSource
  refund: { settlement_type: "store_credit"; amount: number; currency_code: string }
  store_credit?: { account_id?: string; transaction_id?: string; balance?: number }
  destination?: AdminSepCancellationDestination | null
  audit?: AdminSepCancellationAuditSummary | null
}

const STORE_CREDIT_MODULE = "store_credit"
const CANCELLATION_REFUND_PURPOSE = "order_cancellation_refund"
const STORE_CREDIT_REFERENCE = "order_cancellation"


const toNumber = (value: unknown): number => MathBN.convert((value ?? 0) as never).toNumber()

const toSafeNumber = (value: unknown): number => {
  if (value === null || value === undefined) return 0
  try {
    const converted = MathBN.convert(value as never).toNumber()
    return Number.isFinite(converted) ? converted : 0
  } catch {
    return 0
  }
}

const sumAmounts = (items: any[] | undefined, field = "amount") =>
  (items ?? []).reduce((sum, item) => sum + toNumber(item?.[field]), 0)

const getPaidRefundableAmount = (order: any): number => {
  const payments = (order.payment_collections ?? []).flatMap((collection: any) => collection.payments ?? [])
  const captured = payments.reduce((sum: number, payment: any) => {
    if (Array.isArray(payment.captures) && payment.captures.length) return sum + sumAmounts(payment.captures)
    if (payment.captured_at) return sum + toNumber(payment.amount)
    return sum
  }, 0)
  const refunded = payments.reduce((sum: number, payment: any) => sum + sumAmounts(payment.refunds), 0)
  return captured - refunded
}


const metadataValue = (metadata: Record<string, any> | null | undefined, key: string) => metadata?.[key]

const hasStoreCreditSignal = (order: any): boolean => {
  const metadata = order?.metadata ?? {}
  if (metadataValue(metadata, "payment_source") === "store_credit") return true
  if (metadataValue(metadata, "store_credit_debit_transaction_id")) return true
  if (toSafeNumber(metadataValue(metadata, "store_credit_amount")) > 0) return true
  const creditLines = Array.isArray(order?.credit_lines) ? order.credit_lines : []
  const transactions = Array.isArray(order?.transactions) ? order.transactions : []
  return creditLines.some((line: any) => line?.reference === "store-credit" && toSafeNumber(line?.amount) > 0)
    || transactions.some((tx: any) => tx?.reference === "order" && tx?.reference_id === order?.id && toSafeNumber(tx?.amount) < 0)
}

const resolvePaymentSource = (order: any): PaymentSource => {
  const storeCredit = hasStoreCreditSignal(order)
  const payments = (order.payment_collections ?? []).flatMap((collection: any) => collection.payments ?? [])
  const captured = payments.filter((payment: { captured_at?: string | Date | null; captures?: { amount: unknown }[]; amount: unknown; provider_id: string }) =>
    (payment.captures?.length ? sumAmounts(payment.captures) : payment.captured_at ? toNumber(payment.amount) : 0) > 0,
  )
  const sources = new Set(captured.map((payment: { provider_id: string }) => payment.provider_id))
  if (sources.size > 1 || (storeCredit && sources.size > 0)) return "mixed"
  const sep = sources.has(SEP_PROVIDER_ID)
  const jibimo = sources.has(JIBIMO_PAYMENT_PROVIDER_ID)
  if (sources.size && !sep && !jibimo) return "unknown"
  if (storeCredit) return "store_credit"
  if (sep) return "sep"
  if (jibimo) return "jibimo"
  return "unknown"
}

type StoreCreditTransaction = Pick<ModuleAccountTransaction, "id" | "account_id" | "amount" | "type" | "reference" | "reference_id">

const findStoreCreditDebit = async (container: MedusaContainer, order: any, customerId: string) => {
  const metadata = order?.metadata ?? {}
  const metadataTxId = metadataValue(metadata, "store_credit_debit_transaction_id")
  const accountId = metadataValue(metadata, "store_credit_account_id")
  if (!accountId && !metadataTxId) return undefined

  const storeCreditModule = container.resolve<IStoreCreditModuleService>(STORE_CREDIT_MODULE)
  const transactions = await storeCreditModule.listAccountTransactions(metadataTxId ? { id: metadataTxId } : { account_id: accountId })
  const reference = metadataValue(metadata, "store_credit_reference") ?? "cart"
  const { data: links } = await container.resolve("query").graph({
    entity: "order_cart", fields: ["cart_id"], filters: { order_id: order.id },
  })
  const referenceId = links[0]?.cart_id
  if (!referenceId || reference !== "cart") return undefined
  const txs = (transactions as StoreCreditTransaction[]).filter((tx) => {
    const type = String(tx?.type ?? "").toLowerCase()
    const isDebit = type === "debit"
    return isDebit
      && (!accountId || tx.account_id === accountId)
      && (!metadataTxId || tx.id === metadataTxId)
      && (!referenceId || (tx.reference === reference && tx.reference_id === referenceId))
  })
  if (txs.length !== 1) return undefined
  const wallet = await storeCreditModule.retrieveStoreCreditAccount(txs[0].account_id)
  return wallet.customer_id === customerId && wallet.currency_code === order.currency_code ? txs[0] : undefined
}

const resolveRefundAmount = async (container: MedusaContainer, order: any, paymentSource: PaymentSource, customerId: string) => {
  if (paymentSource === "store_credit") {
    const debit = await findStoreCreditDebit(container, order, customerId)
    if (debit) return { amount: Math.abs(toNumber(debit.amount)), debit_transaction_id: debit.id, account_id: debit.account_id }
    return { amount: 0, debit_transaction_id: undefined, account_id: undefined }
  }
  if (paymentSource === "sep") {
    const attempts = await checkoutAdmissions(container).listCheckoutAdmissions({
      order_id: order.id, method: "sep", status: "applied", customer_id: customerId,
    }, { take: 2 })
    const [attempt] = attempts
    const collectionId = attempt?.payment_collection_id
    const sessionId = attempt?.payment_session_id
    if (attempts.length !== 1 || attempt?.gateway_disputed_at || attempt?.wallet_credit_transaction_id ||
        attempt?.wallet_account_id || !attempt?.payment_id || !collectionId || !sessionId || !attempt.verified_at || !attempt.gateway_transaction_id
        || order.currency_code !== "irr" || order.payment_collections?.length !== 1
        || order.payment_collections[0]?.id !== collectionId) {
      return { amount: 0, debit_transaction_id: undefined, account_id: undefined }
    }
    const amount = toSafeNumber(attempt.amount)
    const state = classifySepCapture(order.payment_collections[0].payments ?? [], { collectionId, sessionId, amount })
    const refundable = state.state === "captured" && state.payment.id === attempt.payment_id
      && MathBN.eq(attempt.verified_amount ?? 0, amount) ? getPaidRefundableAmount(order) : 0
    return { amount: refundable, debit_transaction_id: undefined, account_id: undefined }
  }
  return { amount: getPaidRefundableAmount(order), debit_transaction_id: undefined, account_id: undefined }
}

const hasFulfillmentQuantities = (item: any): boolean => {
  const detail = item?.detail ?? {}
  return [
    item?.fulfilled_quantity,
    item?.shipped_quantity,
    item?.delivered_quantity,
    detail?.fulfilled_quantity,
    detail?.shipped_quantity,
    detail?.delivered_quantity,
  ].some((quantity) => toSafeNumber(quantity) > 0)
}

const hasFulfillmentOrShipment = (order: any): boolean => {
  if (Array.isArray(order?.fulfillments) && order.fulfillments.some(
    (fulfillment: { canceled_at?: unknown; shipped_at?: unknown; delivered_at?: unknown }) =>
      !fulfillment.canceled_at || fulfillment.shipped_at || fulfillment.delivered_at,
  )) return true
  return Array.isArray(order?.items) && order.items.some(hasFulfillmentQuantities)
}

async function loadOrderRecord(container: MedusaContainer, orderId: string) {
  const query = container.resolve("query")
  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id", "display_id", "customer_id", "email", "currency_code", "status", "canceled_at", "total", "payment_status", "fulfillment_status", "metadata",
      "customer.id", "customer.email", "customer.first_name", "customer.last_name", "customer.phone",
      "credit_lines.id", "credit_lines.amount", "credit_lines.reference", "credit_lines.reference_id",
      "transactions.id", "transactions.amount", "transactions.reference", "transactions.reference_id",
      "payment_collections.id", "payment_collections.payment_sessions.id", "payment_collections.payment_sessions.provider_id",
      "payment_collections.payments.id", "payment_collections.payments.amount",
      "payment_collections.payments.captured_at", "payment_collections.payments.canceled_at", "payment_collections.payments.provider_id",
      "payment_collections.payments.currency_code", "payment_collections.payments.payment_collection_id",
      "payment_collections.payments.payment_session.id", "payment_collections.payments.captures.payment_id",
      "payment_collections.payments.captures.amount", "payment_collections.payments.refunds.amount",
      "fulfillments.id", "fulfillments.canceled_at", "fulfillments.shipped_at", "fulfillments.delivered_at",
      "items.detail.version", "items.detail.fulfilled_quantity", "items.detail.shipped_quantity", "items.detail.delivered_quantity",
    ],
    filters: { id: orderId },
  })
  const order = data?.[0]
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "سفارش یافت نشد.")
  return order
}

async function loadCancellationOrder(container: MedusaContainer, input: Input) {
  const order = await loadOrderRecord(container, input.order_id)
  if (input.actor_type !== "admin") {
    if (!input.customer_id || order.customer_id !== input.customer_id) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "شما اجازه لغو این سفارش را ندارید.")
    }
  } else if (!order.customer_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "سفارش فاقد مشتری معتبر برای تسویه کیف پول است.")
  }
  return order
}

async function isSepOrderRecord(container: MedusaContainer, order: any): Promise<boolean> {
  const hasSepCollectionSignal = (order?.payment_collections ?? []).some(
    (collection: any) =>
      collection?.payments?.some((payment: any) => payment?.provider_id === SEP_PROVIDER_ID) ||
      collection?.payment_sessions?.some((session: any) => session?.provider_id === SEP_PROVIDER_ID),
  )
  if (hasSepCollectionSignal || order?.metadata?.cancellation_refund?.original_payment_source === "sep") {
    return true
  }
  const admissions = await checkoutAdmissions(container).listCheckoutAdmissions(
    { order_id: order.id, method: "sep" },
    { take: 1 },
  )
  return admissions.length > 0
}

async function findDestinationWallet(
  container: MedusaContainer,
  order: any,
): Promise<AdminSepCancellationDestination | null> {
  const customerId = typeof order?.customer_id === "string" && order.customer_id ? order.customer_id : null
  if (!customerId) return null

  let storeCreditAccountId: string | null = null
  if (order.currency_code === "irr") {
    const storeCredit = container.resolve<IStoreCreditModuleService>(STORE_CREDIT_MODULE)
    const accounts = await storeCredit.listStoreCreditAccounts(
      { customer_id: customerId, currency_code: "irr" },
      { take: 1 },
    )
    storeCreditAccountId = accounts[0]?.id ?? null
  }

  const customerName = [order?.customer?.first_name, order?.customer?.last_name]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(" ")
    .trim()

  return {
    settlement_type: "store_credit",
    customer_id: customerId,
    customer_email: order?.customer?.email ?? order?.email ?? null,
    customer_name: customerName || null,
    store_credit_account_id: storeCreditAccountId,
    currency_code: "irr",
  }
}

function toAuditSummary(audit: any): AdminSepCancellationAuditSummary {
  return {
    id: audit.id,
    status: audit.status,
    reason: audit.reason ?? null,
    initiated_by_actor_type: audit.initiated_by_actor_type ?? null,
    initiated_by_actor_id: audit.initiated_by_actor_id ?? null,
    ledger_reference_id: audit.ledger_reference_id ?? null,
  }
}

async function evaluateSepRefundEvidence(
  container: MedusaContainer,
  order: any,
  customerId: string,
  options: { allowDisputed?: boolean } = {},
) {
  const admissions = await checkoutAdmissions(container).listCheckoutAdmissions(
    { order_id: order.id, method: "sep", status: "applied", customer_id: customerId },
    { take: 2 },
  )
  const [attempt] = admissions
  if (admissions.length !== 1) {
    return {
      ok: false as const,
      reason_code: "missing_sep_evidence",
      reason: "Matching applied SEP payment evidence was not found.",
    }
  }
  if (!options.allowDisputed && attempt.gateway_disputed_at) {
    return {
      ok: false as const,
      reason_code: "sep_disputed",
      reason: "SEP payment is disputed and requires financial review.",
    }
  }
  if (attempt.wallet_credit_transaction_id || attempt.wallet_account_id) {
    return {
      ok: false as const,
      reason_code: "sep_already_credited",
      reason: "SEP payment has already been settled as unapplied wallet credit.",
    }
  }
  const collectionId = attempt.payment_collection_id
  const sessionId = attempt.payment_session_id
  if (
    !attempt.payment_id ||
    !collectionId ||
    !sessionId ||
    !attempt.verified_at ||
    !attempt.gateway_transaction_id ||
    order.currency_code !== "irr" ||
    order.payment_collections?.length !== 1 ||
    order.payment_collections[0]?.id !== collectionId
  ) {
    return {
      ok: false as const,
      reason_code: "missing_sep_evidence",
      reason: "Captured SEP payment evidence is incomplete.",
    }
  }
  const amount = toSafeNumber(attempt.amount)
  const captureState = classifySepCapture(order.payment_collections[0].payments ?? [], {
    collectionId,
    sessionId,
    amount,
  })
  const refundable =
    captureState.state === "captured" &&
    captureState.payment.id === attempt.payment_id &&
    MathBN.eq(attempt.verified_amount ?? 0, amount)
      ? getPaidRefundableAmount(order)
      : 0
  if (!Number.isSafeInteger(refundable) || refundable <= 0) {
    return {
      ok: false as const,
      reason_code: "no_refundable_amount",
      reason: "No refundable captured SEP Rial amount is available for this order.",
    }
  }
  return {
    ok: true as const,
    attempt,
    amount: refundable,
  }
}

async function evaluateAdminSepCancellationUnlocked(
  container: MedusaContainer,
  orderId: string,
): Promise<AdminSepCancellationEligibility> {
  const order = await loadOrderRecord(container, orderId)
  const displayId = order.display_id != null && Number.isFinite(Number(order.display_id)) ? Number(order.display_id) : null
  const cancellations = container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
  const audits = await cancellations.listOrderCancellations(
    { order_id: orderId, status: ["pending", "failed", "completed"] },
    { take: 5 },
  )
  const sep = await isSepOrderRecord(container, order)

  if (!sep && audits.length === 0) {
    return {
      order_id: order.id,
      display_id: displayId,
      sep: false,
      state: "unavailable",
      can_cancel: false,
      can_resume: false,
      read_only: false,
      reason_code: "non_sep_order",
      reason: "Order is not a SEP order. Use the native Medusa Cancel order action.",
      refund: null,
      destination: null,
      store_credit: null,
      audit: null,
    }
  }

  const destination = await findDestinationWallet(container, order)

  if (audits.length > 0) {
    const [audit] = audits
    const auditSummary = audits.length === 1 ? toAuditSummary(audit) : null
    const review = (
      reason_code: string,
      reason: string,
      refund: AdminSepCancellationEligibility["refund"] = null,
      store_credit: AdminSepCancellationEligibility["store_credit"] = null,
    ): AdminSepCancellationEligibility => ({
      order_id: order.id,
      display_id: displayId,
      sep,
      state: "requires_review",
      can_cancel: false,
      can_resume: false,
      read_only: false,
      reason_code,
      reason,
      refund,
      destination,
      store_credit,
      audit: auditSummary,
    })

    if (audits.length !== 1) {
      return review("multiple_audits", "Multiple active cancellation audits exist; financial review is required.")
    }
    if (!sep) {
      return review("non_sep_audit", "Cancellation audit exists on a non-SEP order; financial review is required.")
    }

    const referenceId = `${CANCELLATION_REFUND_PURPOSE}:${order.id}`
    const auditAmount = toSafeNumber(audit.amount)
    if (
      !order.customer_id ||
      audit.customer_id !== order.customer_id ||
      order.currency_code !== "irr" ||
      audit.currency_code !== "irr" ||
      !Number.isSafeInteger(auditAmount) ||
      auditAmount <= 0 ||
      (audit.ledger_reference_id && audit.ledger_reference_id !== referenceId) ||
      !audit.store_credit_account_id
    ) {
      return review(
        "audit_mismatch",
        "Cancellation audit fields or wallet reference cannot be verified; settlement is held for review.",
      )
    }

    const paymentSource = resolvePaymentSource(order)
    if (paymentSource !== "sep") {
      return review(
        "sep_evidence_mismatch",
        "Order payment source does not match a single captured SEP payment; settlement is held for review.",
      )
    }

    const isCompleted = audit.status === "completed"
    const sepEvidence = await evaluateSepRefundEvidence(container, order, order.customer_id, {
      allowDisputed: isCompleted,
    })
    if (!sepEvidence.ok || sepEvidence.amount !== auditAmount) {
      return review(
        sepEvidence.ok ? "sep_amount_mismatch" : sepEvidence.reason_code,
        sepEvidence.ok
          ? "Captured SEP payment amount does not match the recorded audit amount; settlement is held for review."
          : sepEvidence.reason,
      )
    }

    const storeCredit = container.resolve<IStoreCreditModuleService>(STORE_CREDIT_MODULE)
    const credit = await recoverSettlementCredit(storeCredit, {
      customer_id: order.customer_id,
      account_id: audit.store_credit_account_id,
      currency_code: "irr",
      amount: auditAmount,
      reference: STORE_CREDIT_REFERENCE,
      reference_id: referenceId,
    }).catch((error: unknown) => {
      if (
        MedusaError.isMedusaError(error) &&
        (error.type === MedusaError.Types.CONFLICT || error.type === MedusaError.Types.NOT_FOUND)
      ) {
        return null
      }
      throw error
    })

    if (!credit || (audit.store_credit_transaction_id && audit.store_credit_transaction_id !== credit.id)) {
      return review(
        "credit_verification_failed",
        "Original wallet credit cannot be verified in the ledger; settlement is held for review.",
        { settlement_type: "store_credit", amount: auditAmount, currency_code: "irr" },
      )
    }

    const refund = { settlement_type: "store_credit" as const, amount: auditAmount, currency_code: "irr" }
    const storeCreditRef = { account_id: audit.store_credit_account_id, transaction_id: credit.id }
    const destinationWithAccount = destination
      ? { ...destination, store_credit_account_id: audit.store_credit_account_id }
      : null
    const isCanceled = order.status === "canceled" || Boolean(order.canceled_at)

    if (isCompleted) {
      if (!isCanceled) {
        return review(
          "inconsistent_order_status",
          "Audit is marked completed while the order is not canceled; financial review is required.",
          refund,
          storeCreditRef,
        )
      }
      return {
        order_id: order.id,
        display_id: displayId,
        sep: true,
        state: "completed",
        can_cancel: false,
        can_resume: false,
        read_only: true,
        reason_code: null,
        reason: null,
        refund,
        destination: destinationWithAccount,
        store_credit: storeCreditRef,
        audit: auditSummary,
      }
    }

    if (!isCanceled && hasFulfillmentOrShipment(order)) {
      return review(
        "fulfillment_conflict",
        "Order has an active fulfillment before cancellation completed; financial review is required.",
        refund,
        storeCreditRef,
      )
    }

    return {
      order_id: order.id,
      display_id: displayId,
      sep: true,
      state: "recoverable",
      can_cancel: false,
      can_resume: true,
      read_only: false,
      reason_code: null,
      reason: "Original wallet credit is verified. Resume settlement to complete the remaining cancellation step without issuing another credit.",
      refund,
      destination: destinationWithAccount,
      store_credit: storeCreditRef,
      audit: auditSummary,
    }
  }

  const unavailable = (reason_code: string, reason: string): AdminSepCancellationEligibility => ({
    order_id: order.id,
    display_id: displayId,
    sep: true,
    state: "unavailable",
    can_cancel: false,
    can_resume: false,
    read_only: false,
    reason_code,
    reason,
    refund: null,
    destination,
    store_credit: null,
    audit: null,
  })

  if (order.canceled_at || order.status === "canceled") {
    return unavailable("order_already_canceled", "Order is already canceled.")
  }
  if (hasFulfillmentOrShipment(order)) {
    return unavailable("order_fulfilled", "Order has an active fulfillment or shipped/delivered quantity and cannot be canceled to wallet.")
  }
  if (!order.customer_id) {
    return unavailable("missing_customer", "Order has no customer beneficiary for a store-credit refund.")
  }
  if (order.currency_code !== "irr") {
    return unavailable("invalid_currency", "Only IRR orders can be refunded to the customer wallet.")
  }

  const paymentSource = resolvePaymentSource(order)
  if (paymentSource === "mixed") {
    return unavailable("mixed_payment_source", "Orders with mixed payment sources are not eligible for wallet cancellation.")
  }
  if (paymentSource === "unknown") {
    return unavailable("unpaid_or_unknown_payment", "Order does not have a captured SEP payment.")
  }
  if (paymentSource !== "sep") {
    return unavailable("non_sep_order", "Order payment source is not SEP.")
  }

  const sepEvidence = await evaluateSepRefundEvidence(container, order, order.customer_id)
  if (!sepEvidence.ok) {
    return unavailable(sepEvidence.reason_code, sepEvidence.reason)
  }

  return {
    order_id: order.id,
    display_id: displayId,
    sep: true,
    state: "eligible",
    can_cancel: true,
    can_resume: false,
    read_only: false,
    reason_code: null,
    reason: null,
    refund: { settlement_type: "store_credit", amount: sepEvidence.amount, currency_code: "irr" },
    destination,
    store_credit: null,
    audit: null,
  }
}

export async function adminSepCancelToWalletEligibility(
  container: MedusaContainer,
  orderId: string,
): Promise<AdminSepCancellationEligibility> {
  return container.resolve(Modules.LOCKING).execute(
    `order-settlement:${orderId}`,
    () => evaluateAdminSepCancellationUnlocked(container, orderId),
    { timeout: 30 },
  )
}

async function evaluateCancellation(container: MedusaContainer, input: Input) {
  const order = await loadCancellationOrder(container, input)
  if (order.canceled_at || order.status === "canceled") throw new MedusaError(MedusaError.Types.INVALID_DATA, "این سفارش قبلاً لغو شده است.")
  if (hasFulfillmentOrShipment(order)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "امکان لغو سفارش ارسال‌شده وجود ندارد.")

  const paymentSource = resolvePaymentSource(order)
  if (paymentSource === "mixed") throw new MedusaError(MedusaError.Types.INVALID_DATA, "لغو سفارش‌های دارای پرداخت ترکیبی در حال حاضر پشتیبانی نمی‌شود.")
  if (paymentSource === "unknown") throw new MedusaError(MedusaError.Types.INVALID_DATA, "منبع پرداخت سفارش قابل تشخیص نیست.")
  if (input.require_sep && paymentSource !== "sep") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "لغو از این مسیر فقط برای سفارش‌های سپ مجاز است.")
  }

  const customerId = order.customer_id as string
  const refund = await resolveRefundAmount(container, order, paymentSource, customerId)
  const amount = refund.amount
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ قابل بازگشت برای این سفارش وجود ندارد.")
  return { order, paymentSource, refund, customerId }
}

export async function cancellationEligibility(container: MedusaContainer, input: Input) {
  try {
    await evaluateCancellation(container, input)
  } catch (error) {
    if (MedusaError.isMedusaError(error) && error.type === MedusaError.Types.INVALID_DATA) return false
    throw error
  }
  const cancellations = container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
  const existing = await cancellations.listOrderCancellations({
    order_id: input.order_id, status: ["pending", "failed", "completed"],
  }, { take: 1 })
  return existing.length === 0
}

const validateAndCreditStep = createStep(
  "validate-and-credit-cancel-order-to-wallet",
  async (input: Input, { container }) => {
    const cancellationService = container.resolve(ORDER_CANCELLATION_MODULE) as any
    const storeCredit = container.resolve(STORE_CREDIT_MODULE) as any

    const existing = await cancellationService.listOrderCancellations({ order_id: input.order_id }, { take: 5 })
    const completed = existing.find((row: any) => row.status === "completed")
    if (completed) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "این سفارش قبلاً به کیف پول بازگشت داده شده است.")
    }
    const unfinished = existing.find((row: { status: string }) => row.status === "pending" || row.status === "failed")
    const trimmedReason = typeof input.reason === "string" ? input.reason.trim() : ""
    if (!unfinished && input.require_reason_on_new && !trimmedReason) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A cancellation reason is required.")
    }

    const { order, paymentSource, refund, customerId } = await evaluateCancellation(container, input)
    const amount = refund.amount
    const idempotency_key = `${CANCELLATION_REFUND_PURPOSE}:${input.order_id}`
    const initiatedByActorType = input.actor_type ?? "customer"
    const initiatedByActorId = input.actor_id ?? customerId

    const audit = unfinished ?? await cancellationService.createOrderCancellations({
      order_id: input.order_id,
      customer_id: customerId,
      amount,
      currency_code: order.currency_code,
      status: "pending",
      reason: trimmedReason || "customer_request",
      initiated_by_actor_type: initiatedByActorType,
      initiated_by_actor_id: initiatedByActorId,
      ledger_reference_id: idempotency_key,
    })

    try {
      if (audit.customer_id !== customerId || audit.currency_code !== order.currency_code || toNumber(audit.amount) !== amount ||
          (audit.ledger_reference_id && audit.ledger_reference_id !== idempotency_key)) {
        throw new MedusaError(MedusaError.Types.CONFLICT, "جزئیات تسویه نیازمند بررسی است.")
      }

      return await withCustomerWallet(container, customerId, order.currency_code, async () => {
        let accountId: string | null = audit.store_credit_account_id ?? null
        if (!accountId && !unfinished) {
          const accounts = await storeCredit.listStoreCreditAccounts({ customer_id: customerId, currency_code: order.currency_code }, { take: 1 })
          const preferred = refund.account_id ? accounts.find((candidate: { id: string }) => candidate.id === refund.account_id) : undefined
          const account = preferred ?? accounts[0] ?? await storeCredit.createStoreCreditAccounts({ customer_id: customerId, currency_code: order.currency_code })
          accountId = account.id
          // Record the intended account before the first ledger write. A restart
          // can recover only the exact credit instead of replaying an unknown write.
          await cancellationService.updateOrderCancellations({ id: audit.id, store_credit_account_id: accountId, ledger_reference_id: idempotency_key })
        }
        if (!accountId) throw new MedusaError(MedusaError.Types.CONFLICT, "وضعیت تسویه نیازمند بررسی است.")
        const settlement = {
          customer_id: customerId, account_id: accountId, amount,
          currency_code: order.currency_code, reference: STORE_CREDIT_REFERENCE, reference_id: idempotency_key,
        } as const
        const tx = unfinished
          ? await recoverSettlementCredit(storeCredit, settlement)
          : await creditSettlementOnce(storeCredit, settlement)
        if (!tx || (audit.store_credit_transaction_id && audit.store_credit_transaction_id !== tx.id)) {
          throw new MedusaError(MedusaError.Types.CONFLICT, "وضعیت واریز به کیف پول نیازمند بررسی است.")
        }
        const updatedAudit = await cancellationService.updateOrderCancellations({
          id: audit.id, status: "pending", store_credit_transaction_id: tx.id, ledger_reference_id: idempotency_key,
        })
        const destination = await findDestinationWallet(container, order)
        return new StepResponse({
          order_id: input.order_id,
          customer_id: customerId,
          canceled_by: audit.initiated_by_actor_id ?? customerId,
          initiated_by_actor_type: audit.initiated_by_actor_type ?? null,
          initiated_by_actor_id: audit.initiated_by_actor_id ?? null,
          reason: audit.reason ?? null,
          recovered: Boolean(unfinished),
          amount,
          currency_code: order.currency_code,
          audit_id: audit.id,
          audit_summary: toAuditSummary(updatedAudit ?? { ...audit, status: "pending", ledger_reference_id: idempotency_key }),
          account_id: accountId,
          transaction_id: tx.id,
          payment_source: paymentSource,
          debit_transaction_id: refund.debit_transaction_id,
          idempotency_key,
          existing_metadata: order.metadata ?? {},
          destination: destination ? { ...destination, store_credit_account_id: accountId } : null,
        }, { audit_id: audit.id, transaction_id: tx.id })
      })
    } catch {
      await cancellationService.updateOrderCancellations({ id: audit.id, status: "failed", error_message: "Wallet settlement requires reconciliation." })
      throw new MedusaError(MedusaError.Types.CONFLICT, "وضعیت واریز به کیف پول نیازمند بررسی است.")
    }
  },
  async (data, { container }) => {
    if (!data?.audit_id) return
    const cancellationService = container.resolve(ORDER_CANCELLATION_MODULE) as any
    await cancellationService.updateOrderCancellations({ id: data.audit_id, status: "failed", error_message: "Order cancellation failed after wallet credit; recover the original ledger entry before resuming." })
  }
)

const completeAuditStep = createStep("complete-cancel-order-to-wallet-audit", async (input: any, { container }) => {
  const cancellationService = container.resolve(ORDER_CANCELLATION_MODULE) as any
  await cancellationService.updateOrderCancellations({ id: input.audit_id, status: "completed", error_message: null })
  return new StepResponse<Output>({
    order_id: input.order_id,
    status: "completed",
    already_processed: false,
    recovered: Boolean(input.recovered),
    payment_source: input.payment_source,
    refund: { settlement_type: "store_credit", amount: input.amount, currency_code: input.currency_code },
    store_credit: { account_id: input.account_id, transaction_id: input.transaction_id },
    destination: input.destination ?? null,
    audit: input.audit_summary ? { ...input.audit_summary, status: "completed" } : null,
  })
})

const applyOrderCancellation = createWorkflow("apply-cancel-order-to-wallet", (input: Input) => {
  const prepared = validateAndCreditStep(input)
  const canceled = cancelOrdersStep({ orderIds: [prepared.order_id], canceled_by: prepared.canceled_by })
  const metadata = transform({ prepared, canceled }, ({ prepared }) => ({
    ...prepared.existing_metadata,
    cancellation_refund: {
      destination: "store_credit",
      amount: prepared.amount,
      currency_code: prepared.currency_code,
      store_credit_transaction_id: prepared.transaction_id,
      store_credit_account_id: prepared.account_id,
      original_debit_transaction_id: prepared.debit_transaction_id,
      original_payment_source: prepared.payment_source,
      idempotency_key: prepared.idempotency_key,
      initiated_by_actor_type: prepared.initiated_by_actor_type,
      initiated_by_actor_id: prepared.initiated_by_actor_id,
      reason: prepared.reason,
      refunded_at: new Date().toISOString(),
    },
  }))
  const audited = updateOrdersStep({ selector: { id: prepared.order_id }, update: { metadata } })
  const result = completeAuditStep(transform({ prepared, audited }, ({ prepared }) => prepared))
  return new WorkflowResponse(result)
})

type FinalizeCanceledMetadataInput = {
  order_id: string
  metadata: Record<string, unknown>
}

const finalizeCanceledOrderMetadata = createWorkflow(
  "finalize-canceled-order-wallet-metadata",
  (input: FinalizeCanceledMetadataInput) => {
    const updated = updateOrdersStep({
      selector: { id: input.order_id },
      update: { metadata: input.metadata },
    })
    return new WorkflowResponse(updated)
  },
)

const cancelUnderLock = createStep("cancel-order-to-wallet-under-lock", async (input: Input, { container }) => {
  const locking = container.resolve(Modules.LOCKING)
  return await locking.execute(`order-settlement:${input.order_id}`, async () => {
    if (input.actor_type === "admin" || input.require_sep) {
      const evaluation = await evaluateAdminSepCancellationUnlocked(container, input.order_id)
      if (evaluation.state === "unavailable") {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, evaluation.reason ?? "Order is not eligible for SEP wallet cancellation.")
      }
      if (evaluation.state === "requires_review") {
        throw new MedusaError(MedusaError.Types.CONFLICT, evaluation.reason ?? "Order settlement requires financial review.")
      }
      if (evaluation.state === "completed") {
        return new StepResponse<Output>({
          order_id: evaluation.order_id,
          payment_source: "sep",
          status: "completed",
          already_processed: true,
          recovered: false,
          refund: evaluation.refund!,
          store_credit: evaluation.store_credit ?? undefined,
          destination: evaluation.destination,
          audit: evaluation.audit,
        })
      }
      if (evaluation.state === "eligible" && input.require_reason_on_new && !input.reason?.trim()) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "A cancellation reason is required.")
      }
    }

    const cancellations = container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
    const order = await loadCancellationOrder(container, input)
    const effectiveCustomerId = order.customer_id as string
    const [audit] = await cancellations.listOrderCancellations({
      order_id: input.order_id, customer_id: effectiveCustomerId, status: ["pending", "failed", "completed"],
    }, { take: 1 })
    const referenceId = `${CANCELLATION_REFUND_PURPOSE}:${input.order_id}`
    if (audit?.store_credit_account_id && (!audit.ledger_reference_id || audit.ledger_reference_id === referenceId)) {
      if ((order.status === "canceled" || Boolean(order.canceled_at)) && audit.currency_code === order.currency_code) {
        const amount = toNumber(audit.amount)
        const source = resolvePaymentSource(order)
        if (source === "sep" || source === "jibimo" || source === "store_credit") {
          const storeCredit = container.resolve<IStoreCreditModuleService>(STORE_CREDIT_MODULE)
          const credit = await recoverSettlementCredit(storeCredit, {
            customer_id: effectiveCustomerId, account_id: audit.store_credit_account_id,
            currency_code: order.currency_code, amount, reference: STORE_CREDIT_REFERENCE,
            reference_id: referenceId,
          })
          if (credit && (!audit.store_credit_transaction_id || audit.store_credit_transaction_id === credit.id)) {
            const wasAlreadyCompleted = audit.status === "completed"
            const existingRefundMeta = (order.metadata as Record<string, any> | undefined)?.cancellation_refund
            if (!existingRefundMeta?.store_credit_transaction_id) {
              await finalizeCanceledOrderMetadata(container).run({
                input: {
                  order_id: order.id,
                  metadata: {
                    ...(order.metadata ?? {}),
                    cancellation_refund: {
                      destination: "store_credit",
                      amount,
                      currency_code: order.currency_code,
                      store_credit_transaction_id: credit.id,
                      store_credit_account_id: audit.store_credit_account_id,
                      original_payment_source: source,
                      idempotency_key: referenceId,
                      initiated_by_actor_type: audit.initiated_by_actor_type ?? null,
                      initiated_by_actor_id: audit.initiated_by_actor_id ?? null,
                      reason: audit.reason ?? null,
                      refunded_at: new Date().toISOString(),
                    },
                  },
                },
              })
            }
            const updatedAudit = wasAlreadyCompleted
              ? audit
              : await cancellations.updateOrderCancellations({
                  id: audit.id, status: "completed", store_credit_transaction_id: credit.id, ledger_reference_id: referenceId, error_message: null,
                })
            const destination = await findDestinationWallet(container, order)
            return new StepResponse<Output>({
              order_id: order.id,
              payment_source: source,
              status: "completed",
              already_processed: wasAlreadyCompleted,
              recovered: !wasAlreadyCompleted,
              refund: { settlement_type: "store_credit", amount, currency_code: order.currency_code },
              store_credit: { account_id: audit.store_credit_account_id, transaction_id: credit.id },
              destination: destination ? { ...destination, store_credit_account_id: audit.store_credit_account_id } : null,
              audit: toAuditSummary(updatedAudit ?? { ...audit, status: "completed", ledger_reference_id: referenceId }),
            })
          }
        }
      }
    }
    const { result } = await applyOrderCancellation(container).run({
      input: {
        ...input,
        customer_id: effectiveCustomerId,
      },
    })
    return new StepResponse(result)
  }, { timeout: 30 })
})

export const cancelOrderToWalletWorkflow = createWorkflow("cancel-order-to-wallet", (input: Input) => {
  return new WorkflowResponse(cancelUnderLock(input))
})

export async function adminCancelSepOrderToWallet(
  container: MedusaContainer,
  input: { order_id: string; actor_id: string; reason?: string },
): Promise<Output> {
  const { result } = await cancelOrderToWalletWorkflow(container).run({
    input: {
      order_id: input.order_id,
      reason: input.reason,
      actor_type: "admin",
      actor_id: input.actor_id,
      require_sep: true,
      require_reason_on_new: true,
    },
  })
  return result
}
