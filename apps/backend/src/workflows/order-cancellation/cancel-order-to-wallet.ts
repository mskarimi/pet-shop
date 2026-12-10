import { MedusaError, MathBN, Modules } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService, ModuleAccountTransaction } from "@medusajs/loyalty-plugin/types"
import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { cancelOrdersStep, updateOrdersStep } from "@medusajs/medusa/core-flows"

import { ORDER_CANCELLATION_MODULE } from "../../modules/order-cancellation"
import type OrderCancellationService from "../../modules/order-cancellation/service"
import { creditSettlementOnce, recoverSettlementCredit } from "../../modules/order-cancellation/settlement-credit"
import { withCustomerWallet } from "../../modules/wallet-top-up/wallet-lock"
import { classifySepCapture, SEP_PROVIDER_ID } from "../../modules/payment-sep/capture-state"
import { JIBIMO_PAYMENT_PROVIDER_ID } from "../../modules/payment-jibimo/utils"
import { checkoutAdmissions } from "../cart/admission"
import type { MedusaContainer } from "@medusajs/framework/types"

type Input = { order_id: string; customer_id: string; reason?: string }
type PaymentSource = "store_credit" | "jibimo" | "sep" | "mixed" | "unknown"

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

async function loadCancellationOrder(container: MedusaContainer, input: Input) {
  const query = container.resolve("query")
  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id", "customer_id", "currency_code", "status", "canceled_at", "total", "payment_status", "fulfillment_status", "metadata",
      "credit_lines.id", "credit_lines.amount", "credit_lines.reference", "credit_lines.reference_id",
      "transactions.id", "transactions.amount", "transactions.reference", "transactions.reference_id",
      "payment_collections.id", "payment_collections.payments.id", "payment_collections.payments.amount",
      "payment_collections.payments.captured_at", "payment_collections.payments.canceled_at", "payment_collections.payments.provider_id",
      "payment_collections.payments.currency_code", "payment_collections.payments.payment_collection_id",
      "payment_collections.payments.payment_session.id", "payment_collections.payments.captures.payment_id",
      "payment_collections.payments.captures.amount", "payment_collections.payments.refunds.amount",
      "fulfillments.id", "fulfillments.canceled_at", "fulfillments.shipped_at", "fulfillments.delivered_at",
      "items.detail.version", "items.detail.fulfilled_quantity", "items.detail.shipped_quantity", "items.detail.delivered_quantity",
    ],
    filters: { id: input.order_id },
  })
  const order = data?.[0]
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "سفارش یافت نشد.")
  if (order.customer_id !== input.customer_id) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "شما اجازه لغو این سفارش را ندارید.")
  return order
}

async function evaluateCancellation(container: MedusaContainer, input: Input) {
  const order = await loadCancellationOrder(container, input)
  if (order.canceled_at || order.status === "canceled") throw new MedusaError(MedusaError.Types.INVALID_DATA, "این سفارش قبلاً لغو شده است.")
  if (hasFulfillmentOrShipment(order)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "امکان لغو سفارش ارسال‌شده وجود ندارد.")

  const paymentSource = resolvePaymentSource(order)
  if (paymentSource === "mixed") throw new MedusaError(MedusaError.Types.INVALID_DATA, "لغو سفارش‌های دارای پرداخت ترکیبی در حال حاضر پشتیبانی نمی‌شود.")
  if (paymentSource === "unknown") throw new MedusaError(MedusaError.Types.INVALID_DATA, "منبع پرداخت سفارش قابل تشخیص نیست.")

  const refund = await resolveRefundAmount(container, order, paymentSource, input.customer_id)
  const amount = refund.amount
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ قابل بازگشت برای این سفارش وجود ندارد.")
  return { order, paymentSource, refund }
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

    const { order, paymentSource, refund } = await evaluateCancellation(container, input)
    const amount = refund.amount
    const idempotency_key = `${CANCELLATION_REFUND_PURPOSE}:${input.order_id}`

    const audit = unfinished ?? await cancellationService.createOrderCancellations({
      order_id: input.order_id,
      customer_id: input.customer_id,
      amount,
      currency_code: order.currency_code,
      status: "pending",
      reason: input.reason ?? "customer_request",
      ledger_reference_id: idempotency_key,
    })

    try {
      if (audit.customer_id !== input.customer_id || audit.currency_code !== order.currency_code || toNumber(audit.amount) !== amount ||
          (audit.ledger_reference_id && audit.ledger_reference_id !== idempotency_key)) {
        throw new MedusaError(MedusaError.Types.CONFLICT, "جزئیات تسویه نیازمند بررسی است.")
      }

      return await withCustomerWallet(container, input.customer_id, order.currency_code, async () => {
        let accountId: string | null = audit.store_credit_account_id ?? null
        if (!accountId && !unfinished) {
          const accounts = await storeCredit.listStoreCreditAccounts({ customer_id: input.customer_id, currency_code: order.currency_code }, { take: 1 })
          const preferred = refund.account_id ? accounts.find((candidate: { id: string }) => candidate.id === refund.account_id) : undefined
          const account = preferred ?? accounts[0] ?? await storeCredit.createStoreCreditAccounts({ customer_id: input.customer_id, currency_code: order.currency_code })
          accountId = account.id
          // Record the intended account before the first ledger write. A restart
          // can recover only the exact credit instead of replaying an unknown write.
          await cancellationService.updateOrderCancellations({ id: audit.id, store_credit_account_id: accountId, ledger_reference_id: idempotency_key })
        }
        if (!accountId) throw new MedusaError(MedusaError.Types.CONFLICT, "وضعیت تسویه نیازمند بررسی است.")
        const settlement = {
          customer_id: input.customer_id, account_id: accountId, amount,
          currency_code: order.currency_code, reference: STORE_CREDIT_REFERENCE, reference_id: idempotency_key,
        } as const
        const tx = unfinished
          ? await recoverSettlementCredit(storeCredit, settlement)
          : await creditSettlementOnce(storeCredit, settlement)
        if (!tx || (audit.store_credit_transaction_id && audit.store_credit_transaction_id !== tx.id)) {
          throw new MedusaError(MedusaError.Types.CONFLICT, "وضعیت واریز به کیف پول نیازمند بررسی است.")
        }
        await cancellationService.updateOrderCancellations({ id: audit.id, status: "pending", store_credit_transaction_id: tx.id, ledger_reference_id: idempotency_key })
        return new StepResponse({ order_id: input.order_id, customer_id: input.customer_id, amount, currency_code: order.currency_code, audit_id: audit.id, account_id: accountId, transaction_id: tx.id, payment_source: paymentSource, debit_transaction_id: refund.debit_transaction_id, idempotency_key, existing_metadata: order.metadata ?? {} }, { audit_id: audit.id, transaction_id: tx.id })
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

const applyOrderCancellation = createWorkflow("apply-cancel-order-to-wallet", (input: Input) => {
  const prepared = validateAndCreditStep(input)
  const canceled = cancelOrdersStep({ orderIds: [prepared.order_id], canceled_by: prepared.customer_id })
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
      refunded_at: new Date().toISOString(),
    },
  }))
  const audited = updateOrdersStep({ selector: { id: prepared.order_id }, update: { metadata } })
  const result = completeAuditStep(transform({ prepared, audited }, ({ prepared }) => prepared))
  return new WorkflowResponse(result)
})

const cancelUnderLock = createStep("cancel-order-to-wallet-under-lock", async (input: Input, { container }) => {
  const locking = container.resolve(Modules.LOCKING)
  return await locking.execute(`order-settlement:${input.order_id}`, async () => {
    const cancellations = container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
    const [audit] = await cancellations.listOrderCancellations({
      order_id: input.order_id, customer_id: input.customer_id, status: ["pending", "failed", "completed"],
    }, { take: 1 })
    const referenceId = `${CANCELLATION_REFUND_PURPOSE}:${input.order_id}`
    if (audit?.store_credit_account_id && (!audit.ledger_reference_id || audit.ledger_reference_id === referenceId)) {
      const order = await loadCancellationOrder(container, input)
      if (order.status === "canceled" && audit.currency_code === order.currency_code) {
        const amount = toNumber(audit.amount)
        const source = resolvePaymentSource(order)
        if (source === "sep" || source === "jibimo" || source === "store_credit") {
          const storeCredit = container.resolve<IStoreCreditModuleService>(STORE_CREDIT_MODULE)
          const credit = await recoverSettlementCredit(storeCredit, {
            customer_id: input.customer_id, account_id: audit.store_credit_account_id,
            currency_code: order.currency_code, amount, reference: STORE_CREDIT_REFERENCE,
            reference_id: referenceId,
          })
          if (credit && (!audit.store_credit_transaction_id || audit.store_credit_transaction_id === credit.id)) {
            await cancellations.updateOrderCancellations({
              id: audit.id, status: "completed", store_credit_transaction_id: credit.id, ledger_reference_id: referenceId, error_message: null,
            })
            return new StepResponse<Output>({
              order_id: order.id, payment_source: source, status: "completed", already_processed: true,
              refund: { settlement_type: "store_credit", amount, currency_code: order.currency_code },
              store_credit: { account_id: audit.store_credit_account_id, transaction_id: credit.id },
            })
          }
        }
      }
    }
    const { result } = await applyOrderCancellation(container).run({ input })
    return new StepResponse(result)
  }, { timeout: 30 })
})

export const cancelOrderToWalletWorkflow = createWorkflow("cancel-order-to-wallet", (input: Input) => {
  return new WorkflowResponse(cancelUnderLock(input))
})
