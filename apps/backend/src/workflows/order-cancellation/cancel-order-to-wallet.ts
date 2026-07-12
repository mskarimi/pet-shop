import { MedusaError, MathBN } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService, ModuleAccountTransaction } from "@medusajs/loyalty-plugin/types"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { cancelOrdersStep, updateOrdersStep } from "@medusajs/medusa/core-flows"

import { ORDER_CANCELLATION_MODULE } from "../../modules/order-cancellation"

type Input = { order_id: string; customer_id: string; reason?: string }
type PaymentSource = "store_credit" | "jibimo" | "mixed" | "unknown"

type Output = {
  order_id: string
  status: "completed"
  already_processed: boolean
  payment_source: PaymentSource
  refund: { settlement_type: "store_credit"; amount: number; currency_code: string }
  store_credit?: { account_id?: string; transaction_id?: string; balance?: number }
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

const hasJibimoSignal = (order: any): boolean => {
  const metadata = order?.metadata ?? {}
  if (metadataValue(metadata, "payment_source") === "jibimo") return true
  const payments = (order.payment_collections ?? []).flatMap((collection: any) => collection.payments ?? [])
  return payments.some((payment: any) => {
    const provider = String(payment?.provider_id ?? payment?.payment_provider_id ?? payment?.metadata?.provider ?? payment?.data?.provider ?? "").toLowerCase()
    return provider.includes("jibimo")
  })
}

const resolvePaymentSource = (order: any): PaymentSource => {
  const storeCredit = hasStoreCreditSignal(order)
  const jibimo = hasJibimoSignal(order)
  if (storeCredit && jibimo) return "mixed"
  if (storeCredit) return "store_credit"
  if (jibimo) return "jibimo"
  return getPaidRefundableAmount(order) > 0 ? "jibimo" : "unknown"
}

type StoreCreditTransaction = Pick<ModuleAccountTransaction, "id" | "account_id" | "amount" | "type" | "reference" | "reference_id">

const findStoreCreditDebit = async (container: any, order: any, customerId: string) => {
  const metadata = order?.metadata ?? {}
  const metadataTxId = metadataValue(metadata, "store_credit_debit_transaction_id")
  const accountId = metadataValue(metadata, "store_credit_account_id")
  if (!accountId && !metadataTxId) return undefined

  const storeCreditModule = container.resolve(STORE_CREDIT_MODULE) as IStoreCreditModuleService
  const transactions = await storeCreditModule.listAccountTransactions(metadataTxId ? { id: metadataTxId } : { account_id: accountId })
  const reference = metadataValue(metadata, "store_credit_reference") ?? "cart"
  const referenceId = metadataValue(metadata, "store_credit_reference_id")
  const txs = (transactions as StoreCreditTransaction[]).filter((tx) => {
    const type = String(tx?.type ?? "").toLowerCase()
    const isDebit = type === "debit"
    return isDebit
      && (!accountId || tx.account_id === accountId)
      && (!metadataTxId || tx.id === metadataTxId)
      && (!referenceId || (tx.reference === reference && tx.reference_id === referenceId))
  })
  return txs[0]
}

const resolveRefundAmount = async (container: any, order: any, paymentSource: PaymentSource, customerId: string) => {
  if (paymentSource === "store_credit") {
    const debit = await findStoreCreditDebit(container, order, customerId)
    if (debit) return { amount: Math.abs(toNumber(debit.amount)), debit_transaction_id: debit.id, account_id: debit.account_id }
    const metadataAmount = toSafeNumber(order?.metadata?.store_credit_amount)
    if (metadataAmount > 0) return { amount: metadataAmount, debit_transaction_id: order?.metadata?.store_credit_debit_transaction_id, account_id: order?.metadata?.store_credit_account_id }
    const creditLineTotal = Math.abs(sumAmounts((order.credit_lines ?? []).filter((line: any) => line?.reference === "store-credit"), "amount"))
    if (creditLineTotal > 0) return { amount: creditLineTotal, debit_transaction_id: undefined, account_id: order?.metadata?.store_credit_account_id }
  }
  return { amount: getPaidRefundableAmount(order), debit_transaction_id: undefined, account_id: undefined }
}

const fulfilledOrShippedStatuses = new Set([
  "partially_fulfilled",
  "fulfilled",
  "partially_shipped",
  "shipped",
  "partially_delivered",
  "delivered",
])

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
  if (fulfilledOrShippedStatuses.has(order?.fulfillment_status)) return true
  if (Array.isArray(order?.fulfillments) && order.fulfillments.some((fulfillment: any) => !fulfillment?.canceled_at)) return true
  return Array.isArray(order?.items) && order.items.some(hasFulfillmentQuantities)
}

const validateAndCreditStep = createStep(
  "validate-and-credit-cancel-order-to-wallet",
  async (input: Input, { container }) => {
    const query = container.resolve("query") as any
    const cancellationService = container.resolve(ORDER_CANCELLATION_MODULE) as any
    const storeCredit = container.resolve(STORE_CREDIT_MODULE) as any

    const existing = await cancellationService.listOrderCancellations({ order_id: input.order_id }, { take: 5 })
    const completed = existing.find((row: any) => row.status === "completed")
    if (completed) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "این سفارش قبلاً به کیف پول بازگشت داده شده است.")
    }
    const creditedFailedAttempt = existing.find((row: any) => row.status === "failed" && row.store_credit_transaction_id)
    if (creditedFailedAttempt) {
      throw new MedusaError(MedusaError.Types.CONFLICT, "لغو سفارش پس از واریز به کیف پول ناموفق بوده و برای جلوگیری از واریز تکراری نیازمند بررسی است.")
    }

    const { data } = await query.graph({
      entity: "order",
      fields: [
        "id", "customer_id", "currency_code", "status", "canceled_at", "total", "payment_status", "fulfillment_status", "metadata",
        "credit_lines.id", "credit_lines.amount", "credit_lines.reference", "credit_lines.reference_id",
        "transactions.id", "transactions.amount", "transactions.reference", "transactions.reference_id",
        "payment_collections.payments.id", "payment_collections.payments.amount", "payment_collections.payments.captured_at", "payment_collections.payments.provider_id", "payment_collections.payments.payment_provider_id", "payment_collections.payments.metadata", "payment_collections.payments.data",
        "payment_collections.payments.captures.amount", "payment_collections.payments.refunds.amount",
        "fulfillments.id", "fulfillments.status", "fulfillments.canceled_at", "fulfillments.shipped_at", "fulfillments.delivered_at",
      ],
      filters: { id: input.order_id },
      options: { throwIfKeyNotFound: false },
    })
    const order = data?.[0]
    if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "سفارش یافت نشد.")
    if (order.customer_id !== input.customer_id) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "شما اجازه لغو این سفارش را ندارید.")
    if (order.canceled_at || order.status === "canceled") throw new MedusaError(MedusaError.Types.INVALID_DATA, "این سفارش قبلاً لغو شده است.")
    if (hasFulfillmentOrShipment(order)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "امکان لغو سفارش ارسال‌شده وجود ندارد.")

    const paymentSource = resolvePaymentSource(order)
    if (paymentSource === "mixed") throw new MedusaError(MedusaError.Types.INVALID_DATA, "لغو سفارش‌های دارای پرداخت ترکیبی در حال حاضر پشتیبانی نمی‌شود.")
    if (paymentSource === "unknown") throw new MedusaError(MedusaError.Types.INVALID_DATA, "منبع پرداخت سفارش قابل تشخیص نیست.")

    const refund = await resolveRefundAmount(container, order, paymentSource, input.customer_id)
    const amount = refund.amount
    if (amount <= 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ قابل بازگشت برای این سفارش وجود ندارد.")
    const idempotency_key = `${CANCELLATION_REFUND_PURPOSE}:${input.order_id}`

    let audit: any
    try {
      audit = await cancellationService.createOrderCancellations({
        order_id: input.order_id,
        customer_id: input.customer_id,
        amount,
        currency_code: order.currency_code,
        status: "pending",
        reason: input.reason ?? "customer_request",
      })
    } catch (e: any) {
      const latest = await cancellationService.listOrderCancellations({ order_id: input.order_id }, { take: 1, order: { created_at: "DESC" } })
      if (latest?.[0]?.status === "completed") throw new MedusaError(MedusaError.Types.INVALID_DATA, "این سفارش قبلاً به کیف پول بازگشت داده شده است.")
      throw new MedusaError(MedusaError.Types.CONFLICT, "درخواست لغو این سفارش در حال پردازش است.")
    }

    try {
      const accounts = await storeCredit.listStoreCreditAccounts({ customer_id: input.customer_id, currency_code: order.currency_code }, { take: 1 })
      const preferred = refund.account_id ? accounts.find((candidate: any) => candidate.id === refund.account_id) : undefined
      const account = preferred ?? accounts[0] ?? await storeCredit.createStoreCreditAccounts({ customer_id: input.customer_id, currency_code: order.currency_code })
      const txs = await storeCredit.creditAccounts([{ account_id: account.id, amount, note: "Refund for canceled order to store credit", reference: STORE_CREDIT_REFERENCE, reference_id: idempotency_key, metadata: { order_id: input.order_id, purpose: CANCELLATION_REFUND_PURPOSE, payment_source: paymentSource, original_debit_transaction_id: refund.debit_transaction_id, idempotency_key } }])
      const tx = txs[0]
      await cancellationService.updateOrderCancellations({ id: audit.id, store_credit_account_id: account.id, store_credit_transaction_id: tx?.id })
      return new StepResponse({ order_id: input.order_id, customer_id: input.customer_id, amount, currency_code: order.currency_code, audit_id: audit.id, account_id: account.id, transaction_id: tx?.id, payment_source: paymentSource, debit_transaction_id: refund.debit_transaction_id, idempotency_key, existing_metadata: order.metadata ?? {} }, { audit_id: audit.id, transaction_id: tx?.id })
    } catch (e: any) {
      await cancellationService.updateOrderCancellations({ id: audit.id, status: "failed", error_message: e?.message ?? "خطا در واریز مبلغ به کیف پول." })
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "خطا در واریز مبلغ به کیف پول.")
    }
  },
  async (data, { container }) => {
    if (!data?.audit_id) return
    const cancellationService = container.resolve(ORDER_CANCELLATION_MODULE) as any
    await cancellationService.updateOrderCancellations({ id: data.audit_id, status: "failed", error_message: "Order cancellation failed after wallet credit; retry is blocked for manual review." })
  }
)

const completeAuditStep = createStep("complete-cancel-order-to-wallet-audit", async (input: any, { container }) => {
  const cancellationService = container.resolve(ORDER_CANCELLATION_MODULE) as any
  await cancellationService.updateOrderCancellations({ id: input.audit_id, status: "completed" })
  return new StepResponse<Output>({
    order_id: input.order_id,
    status: "completed",
    already_processed: false,
    payment_source: input.payment_source,
    refund: { settlement_type: "store_credit", amount: input.amount, currency_code: input.currency_code },
    store_credit: { account_id: input.account_id, transaction_id: input.transaction_id },
  })
})

export const cancelOrderToWalletWorkflow = createWorkflow("cancel-order-to-wallet", (input: Input) => {
  const prepared = validateAndCreditStep(input)
  cancelOrdersStep({ orderIds: [prepared.order_id], canceled_by: prepared.customer_id })
  updateOrdersStep({ selector: { id: prepared.order_id }, update: { metadata: { ...prepared.existing_metadata, cancellation_refund: { destination: "store_credit", amount: prepared.amount, currency_code: prepared.currency_code, store_credit_transaction_id: prepared.transaction_id, store_credit_account_id: prepared.account_id, original_debit_transaction_id: prepared.debit_transaction_id, original_payment_source: prepared.payment_source, idempotency_key: prepared.idempotency_key, refunded_at: new Date().toISOString() } } } } as any)
  const result = completeAuditStep(prepared)
  return new WorkflowResponse(result)
})
