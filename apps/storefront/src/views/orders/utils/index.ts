import type { TFunction } from "i18next"

import { convertToLocale } from "@lib/util/money"

import { ORDER_STATUS_TONES } from "../constants"
import type { AccountOrder, OrderStatusConfig } from "../types"

export const EMPTY_ORDER_VALUE = "—"

export const getOrderDisplayNumber = (order: AccountOrder) =>
  order.display_id ? `#${order.display_id}` : order.id

export const getOrderItemCount = (order: AccountOrder) =>
  order.items?.reduce((total, item) => total + item.quantity, 0) ?? 0

export const getOrderProductCount = (order: AccountOrder) =>
  order.items?.length ?? 0

export const formatOrderDate = (date: string | Date) =>
  new Intl.DateTimeFormat("fa-IR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date(date))

export const formatOrderTotal = (order: AccountOrder) =>
  convertToLocale({
    amount: order.total,
    currency_code: order.currency_code,
  })

export const formatOrderAmount = (
  order: AccountOrder,
  amount?: number | null,
) => {
  if (typeof amount !== "number") {
    return EMPTY_ORDER_VALUE
  }

  return convertToLocale({
    amount,
    currency_code: order.currency_code,
  })
}

type OrderPaymentCollection = NonNullable<
  AccountOrder["payment_collections"]
>[number]

type OrderPayment = NonNullable<OrderPaymentCollection["payments"]>[number]

const isCapturedPayment = (payment: OrderPayment) =>
  Boolean(payment.captured_at || payment.captured_amount)

const getPaymentCollectionStatus = (order: AccountOrder) => {
  const collections = order.payment_collections ?? []

  if (collections.some((collection) => collection.status === "failed")) {
    return "payment_failed"
  }

  if (collections.some((collection) => collection.status === "canceled")) {
    return "canceled"
  }

  if (
    collections.some(
      (collection) =>
        collection.status === "completed" ||
        collection.completed_at ||
        collection.captured_amount ||
        collection.payments?.some(isCapturedPayment),
    )
  ) {
    return "paid"
  }

  if (collections.some((collection) => collection.status === "authorized")) {
    return "authorized"
  }

  if (
    collections.some(
      (collection) =>
        collection.status === "awaiting" || collection.status === "not_paid",
    )
  ) {
    return "payment_pending"
  }

  return undefined
}

export const getDerivedOrderStatus = (order: AccountOrder) => {
  const orderStatus = order.status
  const fulfillmentStatus: string | undefined = order.fulfillment_status
  const paymentStatus: string | undefined = order.payment_status

  if (orderStatus === "canceled") {
    return "canceled"
  }

  if (fulfillmentStatus === "fulfilled" || fulfillmentStatus === "shipped") {
    return "fulfilled"
  }

  if (fulfillmentStatus === "delivered") {
    return "delivered"
  }

  if (paymentStatus === "captured" || paymentStatus === "paid") {
    return "captured"
  }

  if (paymentStatus === "authorized") {
    return "authorized"
  }

  if (paymentStatus === "pending" || paymentStatus === "awaiting") {
    return "payment_pending"
  }

  if (paymentStatus === "not_paid") {
    return "payment_pending"
  }

  if (paymentStatus === "requires_action") {
    return "requires_action"
  }

  if (paymentStatus === "canceled") {
    return "canceled"
  }

  if (
    paymentStatus === "payment_failed" ||
    paymentStatus === "failed" ||
    paymentStatus === "error"
  ) {
    return "payment_failed"
  }

  const collectionStatus = getPaymentCollectionStatus(order)

  if (collectionStatus) {
    return collectionStatus
  }

  return orderStatus || "pending"
}

export const getOrderStatusConfig = (
  order: AccountOrder,
  t: TFunction,
): OrderStatusConfig => {
  const status = getDerivedOrderStatus(order)

  return (
    getOrderStatusBadgeConfig(status, t) ?? {
      label: status,
      tone: "slate",
    }
  )
}

export const getOrderStatusBadgeConfig = (
  status: string | undefined | null,
  t: TFunction,
): OrderStatusConfig | null => {
  if (!status) {
    return null
  }

  const translationKey = `orders.status.${status}`
  const label = t(translationKey)

  return {
    label: label === translationKey ? status : label,
    tone: ORDER_STATUS_TONES[status] ?? "slate",
  }
}

type CancelableOrderFields = AccountOrder & {
  can_cancel_to_wallet?: boolean
  can_cancel?: boolean
  cancelable?: boolean
  refund_status?: string | null
  refundable_amount?: number | null
  refund_total?: number | null
  refunded_total?: number | null
  store_credit_refund_total?: number | null
}

const PAID_PAYMENT_STATUSES = new Set(["captured", "paid", "completed"])
const UNSAFE_FULFILLMENT_STATUSES = new Set([
  "fulfilled",
  "partially_fulfilled",
  "shipped",
  "partially_shipped",
  "delivered",
])
const REFUNDED_STATUSES = new Set([
  "refunded",
  "partially_refunded",
  "store_credit_refunded",
  "wallet_refunded",
  "completed",
])

const hasCapturedPayment = (order: CancelableOrderFields) =>
  order.payment_collections?.some((collection) =>
    collection.payments?.some(
      (payment) =>
        Boolean(payment.captured_at) ||
        Number(payment.captured_amount ?? 0) > 0,
    ),
  ) ?? false

const getRefundableAmount = (order: CancelableOrderFields) => {
  if (typeof order.refundable_amount === "number") {
    return order.refundable_amount
  }

  const paidTotal = typeof order.total === "number" ? order.total : 0
  const refundedTotal =
    typeof order.refunded_total === "number"
      ? order.refunded_total
      : typeof order.refund_total === "number"
        ? order.refund_total
        : 0

  return Math.max(paidTotal - refundedTotal, 0)
}

export const isOrderCancelableToWallet = (order: AccountOrder) => {
  const cancelableOrder = order as CancelableOrderFields

  if (cancelableOrder.can_cancel_to_wallet === true) {
    return getRefundableAmount(cancelableOrder) > 0
  }

  if (
    cancelableOrder.can_cancel_to_wallet === false ||
    cancelableOrder.can_cancel === false ||
    cancelableOrder.cancelable === false
  ) {
    return false
  }

  if (cancelableOrder.status === "canceled") {
    return false
  }

  const fulfillmentStatus = cancelableOrder.fulfillment_status
  if (fulfillmentStatus && UNSAFE_FULFILLMENT_STATUSES.has(fulfillmentStatus)) {
    return false
  }

  const refundStatus = cancelableOrder.refund_status
  if (refundStatus && REFUNDED_STATUSES.has(refundStatus)) {
    return false
  }

  if (Number(cancelableOrder.store_credit_refund_total ?? 0) > 0) {
    return false
  }

  const paymentStatus = cancelableOrder.payment_status
  const isPaid =
    Boolean(paymentStatus && PAID_PAYMENT_STATUSES.has(paymentStatus)) ||
    hasCapturedPayment(cancelableOrder)

  if (!isPaid) {
    return false
  }

  if (
    cancelableOrder.can_cancel === true ||
    cancelableOrder.cancelable === true
  ) {
    return getRefundableAmount(cancelableOrder) > 0
  }

  return getRefundableAmount(cancelableOrder) > 0
}
