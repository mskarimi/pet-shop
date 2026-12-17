import type { MedusaContainer } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService, ModuleAccountTransaction } from "@medusajs/loyalty-plugin/types"

import { JIBIMO_PAYMENT_PROVIDER_ID } from "../../modules/payment-jibimo/utils"
import { classifySepCapture, SEP_PROVIDER_ID } from "../../modules/payment-sep/capture-state"
import { checkoutAdmissions } from "../cart/admission"
import { isSepFollowUpTerminalUnpaid, readSepFollowUpState } from "../order/sep-follow-up-state"

export type PaymentSource = "store_credit" | "jibimo" | "sep" | "mixed" | "unknown"

export const STORE_CREDIT_MODULE = "store_credit"

export const toNumber = (value: unknown): number => MathBN.convert((value ?? 0) as never).toNumber()

export const toSafeNumber = (value: unknown): number => {
  if (value === null || value === undefined) return 0
  try {
    const converted = MathBN.convert(value as never).toNumber()
    return Number.isFinite(converted) ? converted : 0
  } catch {
    return 0
  }
}

export const sumAmounts = (items: any[] | undefined, field = "amount") =>
  (items ?? []).reduce((sum, item) => sum + toNumber(item?.[field]), 0)

export const metadataValue = (metadata: Record<string, any> | null | undefined, key: string) => metadata?.[key]

export const getPaidRefundableAmount = (order: any): number => {
  const payments = (order.payment_collections ?? []).flatMap((collection: any) => collection.payments ?? [])
  const captured = payments.reduce((sum: number, payment: any) => {
    if (Array.isArray(payment.captures) && payment.captures.length) return sum + sumAmounts(payment.captures)
    if (payment.captured_at) return sum + toNumber(payment.amount)
    return sum
  }, 0)
  const refunded = payments.reduce((sum: number, payment: any) => sum + sumAmounts(payment.refunds), 0)
  return captured - refunded
}

export const hasStoreCreditSignal = (order: any): boolean => {
  const metadata = order?.metadata ?? {}
  if (metadataValue(metadata, "payment_source") === "store_credit") return true
  if (metadataValue(metadata, "store_credit_debit_transaction_id")) return true
  if (toSafeNumber(metadataValue(metadata, "store_credit_amount")) > 0) return true
  if (metadataValue(metadata, "cancellation_refund")?.original_payment_source === "store_credit") return true
  const creditLines = Array.isArray(order?.credit_lines) ? order.credit_lines : []
  const transactions = Array.isArray(order?.transactions) ? order.transactions : []
  return creditLines.some((line: any) => line?.reference === "store-credit" && toSafeNumber(line?.amount) > 0)
    || transactions.some((tx: any) => tx?.reference === "order" && tx?.reference_id === order?.id && toSafeNumber(tx?.amount) < 0)
}

export const resolvePaymentSource = (order: any): PaymentSource => {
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

export async function loadOrderRecord(container: MedusaContainer, orderId: string) {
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

export async function isSepOrderRecord(container: MedusaContainer, order: any): Promise<boolean> {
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

function getOrderPayments(order: any): any[] {
  return (order?.payment_collections ?? []).flatMap((collection: any) => collection?.payments ?? [])
}

function hasPositiveNonCanceledPayment(order: any): boolean {
  return getOrderPayments(order).some((payment: any) => !payment?.canceled_at && toSafeNumber(payment?.amount) > 0)
}

function hasNonStoreCreditPositiveCreditLine(order: any): boolean {
  const creditLines = Array.isArray(order?.credit_lines) ? order.credit_lines : []
  return creditLines.some((line: any) => line?.reference !== "store-credit" && toSafeNumber(line?.amount) > 0)
}

export async function resolveAuthoritativePaymentSource(
  container: MedusaContainer,
  order: any,
): Promise<PaymentSource> {
  const baseSource = resolvePaymentSource(order)
  const sepSignal = await isSepOrderRecord(container, order)
  const storeCreditSignal = hasStoreCreditSignal(order)

  if (
    baseSource === "mixed" ||
    (sepSignal && storeCreditSignal) ||
    (storeCreditSignal && (hasPositiveNonCanceledPayment(order) || hasNonStoreCreditPositiveCreditLine(order)))
  ) {
    return "mixed"
  }
  if (baseSource === "sep" || sepSignal) return "sep"
  if (baseSource === "store_credit" || storeCreditSignal) return "store_credit"
  if (baseSource === "jibimo") return "jibimo"
  return "unknown"
}

export async function resolveOrderAuthoritativePaymentSource(
  container: MedusaContainer,
  orderId: string,
): Promise<PaymentSource> {
  const order = await loadOrderRecord(container, orderId)
  return resolveAuthoritativePaymentSource(container, order)
}

export type StoreCreditTransaction = Pick<
  ModuleAccountTransaction,
  "id" | "account_id" | "amount" | "type" | "reference" | "reference_id"
>

export async function findStoreCreditDebit(
  container: MedusaContainer,
  order: any,
  customerId: string,
): Promise<StoreCreditTransaction | undefined> {
  const metadata = order?.metadata ?? {}
  const reference = metadataValue(metadata, "store_credit_reference") ?? "cart"
  if (reference !== "cart") return undefined

  const { data: links } = await container.resolve("query").graph({
    entity: "order_cart",
    fields: ["cart_id"],
    filters: { order_id: order.id },
  })
  const referenceId = links[0]?.cart_id
  if (!referenceId) return undefined

  const metadataTxId = metadataValue(metadata, "store_credit_debit_transaction_id")
  const storeCreditLines = (Array.isArray(order?.credit_lines) ? order.credit_lines : []).filter(
    (line: any) => line?.reference === "store-credit" && toSafeNumber(line?.amount) > 0,
  )
  const singleLineAccountId = storeCreditLines.length === 1 && typeof storeCreditLines[0]?.reference_id === "string"
    ? storeCreditLines[0].reference_id
    : undefined
  const accountId = metadataValue(metadata, "store_credit_account_id") ?? singleLineAccountId
  if (!accountId && !metadataTxId) return undefined

  const storeCreditModule = container.resolve<IStoreCreditModuleService>(STORE_CREDIT_MODULE)
  const filter = {
    ...(metadataTxId ? { id: metadataTxId } : { account_id: accountId }),
    reference: "cart",
    reference_id: referenceId,
  }
  const transactions = await storeCreditModule.listAccountTransactions(
    filter as typeof filter & Parameters<IStoreCreditModuleService["listAccountTransactions"]>[0],
  )
  const txs = (transactions as StoreCreditTransaction[]).filter((tx) => {
    const type = String(tx?.type ?? "").toLowerCase()
    return type === "debit"
      && (!accountId || tx.account_id === accountId)
      && (!metadataTxId || tx.id === metadataTxId)
      && tx.reference === reference
      && tx.reference_id === referenceId
  })
  if (txs.length !== 1) return undefined

  const wallet = await storeCreditModule.retrieveStoreCreditAccount(txs[0].account_id)
  return wallet.customer_id === customerId && wallet.currency_code === order.currency_code ? txs[0] : undefined
}

export async function evaluateWalletPaidRefundEvidence(
  container: MedusaContainer,
  order: any,
  customerId: string,
) {
  if (order.currency_code !== "irr") {
    return {
      ok: false as const,
      reason_code: "invalid_currency",
      reason: "Only IRR orders can be refunded to the customer wallet.",
    }
  }

  if (
    resolvePaymentSource(order) !== "store_credit" ||
    hasPositiveNonCanceledPayment(order) ||
    hasNonStoreCreditPositiveCreditLine(order)
  ) {
    return {
      ok: false as const,
      reason_code: "mixed_payment_source",
      reason: "Orders with mixed payment sources are not eligible for wallet cancellation.",
    }
  }

  const debit = await findStoreCreditDebit(container, order, customerId)
  if (!debit) {
    return {
      ok: false as const,
      reason_code: "missing_wallet_debit",
      reason: "Matching original wallet checkout debit was not found.",
    }
  }

  const amount = Math.abs(toSafeNumber(debit.amount))
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return {
      ok: false as const,
      reason_code: "no_refundable_amount",
      reason: "No refundable wallet debit Rial amount is available for this order.",
    }
  }

  const metadataAmount = metadataValue(order.metadata, "store_credit_amount")
  if (metadataAmount !== null && metadataAmount !== undefined && toSafeNumber(metadataAmount) !== amount) {
    return {
      ok: false as const,
      reason_code: "wallet_debit_mismatch",
      reason: "Original wallet checkout debit does not match the order payment evidence.",
    }
  }

  const storeCreditLines = (Array.isArray(order?.credit_lines) ? order.credit_lines : []).filter(
    (line: any) => line?.reference === "store-credit" && toSafeNumber(line?.amount) > 0,
  )
  if (storeCreditLines.length > 0 && sumAmounts(storeCreditLines) !== amount) {
    return {
      ok: false as const,
      reason_code: "wallet_debit_mismatch",
      reason: "Original wallet checkout debit does not match the order payment evidence.",
    }
  }

  return {
    ok: true as const,
    debit,
    amount,
    debit_transaction_id: debit.id,
    account_id: debit.account_id,
  }
}

export async function evaluateSepRefundEvidence(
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
  const control = readSepFollowUpState(attempt.follow_up_control)
  const orderUnpaidMeta =
    order?.metadata?.sep_payment_outcome &&
    typeof order.metadata.sep_payment_outcome === "object" &&
    (order.metadata.sep_payment_outcome as { status?: unknown }).status === "unpaid"
  if (isSepFollowUpTerminalUnpaid(control) || orderUnpaidMeta) {
    return {
      ok: false as const,
      reason_code: "sep_follow_up_unpaid",
      reason: "Order was canceled as unpaid after SEP follow-up checks failed. No wallet credit was issued.",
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
