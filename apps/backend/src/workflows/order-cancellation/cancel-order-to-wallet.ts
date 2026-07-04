import { MedusaError, MathBN } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { cancelOrdersStep } from "@medusajs/medusa/core-flows"

import { ORDER_CANCELLATION_MODULE } from "../../modules/order-cancellation"

type Input = { order_id: string; customer_id: string; reason?: string }
type Output = {
  order_id: string
  status: "completed"
  refund: { settlement_type: "store_credit"; amount: number; currency_code: string }
  store_credit?: { account_id?: string; transaction_id?: string; balance?: number }
}

const STORE_CREDIT_MODULE = "store_credit"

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
        "id", "customer_id", "currency_code", "status", "canceled_at", "total", "payment_status", "fulfillment_status",
        "payment_collections.payments.id", "payment_collections.payments.amount", "payment_collections.payments.captured_at",
        "payment_collections.payments.captures.amount", "payment_collections.payments.refunds.amount",
        "fulfillments.id", "fulfillments.canceled_at", "items.fulfilled_quantity", "items.shipped_quantity", "items.delivered_quantity",
        "items.detail.fulfilled_quantity", "items.detail.shipped_quantity", "items.detail.delivered_quantity",
      ],
      filters: { id: input.order_id },
      options: { throwIfKeyNotFound: false },
    })
    const order = data?.[0]
    if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "سفارش یافت نشد.")
    if (order.customer_id !== input.customer_id) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "شما اجازه لغو این سفارش را ندارید.")
    if (order.canceled_at || order.status === "canceled") throw new MedusaError(MedusaError.Types.INVALID_DATA, "این سفارش قبلاً لغو شده است.")
    if (hasFulfillmentOrShipment(order)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "امکان لغو سفارش ارسال‌شده وجود ندارد.")

    const amount = getPaidRefundableAmount(order)
    if (amount <= 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ قابل بازگشت برای این سفارش وجود ندارد.")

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
      const account = accounts[0] ?? await storeCredit.createStoreCreditAccounts({ customer_id: input.customer_id, currency_code: order.currency_code })
      const txs = await storeCredit.creditAccounts([{ account_id: account.id, amount, note: "Refund for canceled order", reference: "order", reference_id: input.order_id }])
      const tx = txs[0]
      await cancellationService.updateOrderCancellations({ id: audit.id, store_credit_account_id: account.id, store_credit_transaction_id: tx?.id })
      return new StepResponse({ order_id: input.order_id, customer_id: input.customer_id, amount, currency_code: order.currency_code, audit_id: audit.id, account_id: account.id, transaction_id: tx?.id }, { audit_id: audit.id, transaction_id: tx?.id })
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
    refund: { settlement_type: "store_credit", amount: input.amount, currency_code: input.currency_code },
    store_credit: { account_id: input.account_id, transaction_id: input.transaction_id },
  })
})

export const cancelOrderToWalletWorkflow = createWorkflow("cancel-order-to-wallet", (input: Input) => {
  const prepared = validateAndCreditStep(input)
  cancelOrdersStep({ orderIds: [prepared.order_id], canceled_by: prepared.customer_id })
  const result = completeAuditStep(prepared)
  return new WorkflowResponse(result)
})
