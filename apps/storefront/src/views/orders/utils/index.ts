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

type OrderAmountValue =
  | number
  | string
  | { valueOf?: () => unknown }
  | null
  | undefined

type OrderWithDisplayTotals = AccountOrder & {
  original_total?: OrderAmountValue
  summary?: AccountOrder["summary"] & {
    original_total?: OrderAmountValue
    current_order_total?: OrderAmountValue
  }
  subtotal?: OrderAmountValue
  item_total?: OrderAmountValue
  shipping_total?: OrderAmountValue
  tax_total?: OrderAmountValue
  total?: OrderAmountValue
}

const parseOrderAmount = (amount: OrderAmountValue) => {
  if (amount === null || amount === undefined) {
    return null
  }

  if (typeof amount === "number") {
    return Number.isFinite(amount) ? amount : null
  }

  if (typeof amount === "string") {
    const normalizedAmount = amount.trim().replace(/,/g, "")

    if (!normalizedAmount) {
      return null
    }

    const parsedAmount = Number(normalizedAmount)

    return Number.isFinite(parsedAmount) ? parsedAmount : null
  }

  if (typeof amount.valueOf === "function") {
    const value = amount.valueOf()

    if (typeof value === "number" || typeof value === "string") {
      return parseOrderAmount(value)
    }
  }

  return null
}

const getPositiveOrderAmount = (amount: OrderAmountValue) => {
  const parsedAmount = parseOrderAmount(amount)

  return parsedAmount !== null && parsedAmount > 0 ? parsedAmount : null
}

const sumPositiveOrderAmounts = (...amounts: OrderAmountValue[]) => {
  let hasAmount = false
  let total = 0

  for (const amount of amounts) {
    const parsedAmount = parseOrderAmount(amount)

    if (parsedAmount !== null) {
      hasAmount = true
      total += parsedAmount
    }
  }

  return hasAmount && total > 0 ? total : null
}

export const getOrderDisplayAmount = (order: AccountOrder) => {
  const displayOrder = order as OrderWithDisplayTotals

  return (
    getPositiveOrderAmount(displayOrder.original_total) ??
    getPositiveOrderAmount(displayOrder.summary?.original_total) ??
    getPositiveOrderAmount(displayOrder.summary?.current_order_total) ??
    sumPositiveOrderAmounts(
      displayOrder.subtotal,
      displayOrder.shipping_total,
      displayOrder.tax_total,
    ) ??
    sumPositiveOrderAmounts(
      displayOrder.item_total,
      displayOrder.shipping_total,
      displayOrder.tax_total,
    ) ??
    parseOrderAmount(displayOrder.total)
  )
}

export const formatOrderTotal = (order: AccountOrder) => {
  const displayAmount = getOrderDisplayAmount(order)

  if (displayAmount === null) {
    return EMPTY_ORDER_VALUE
  }

  return convertToLocale({
    amount: displayAmount,
    currency_code: order.currency_code,
  })
}

export const formatOrderAmount = (
  order: AccountOrder,
  amount?: OrderAmountValue,
) => {
  const parsedAmount = parseOrderAmount(amount)

  if (parsedAmount === null) {
    return EMPTY_ORDER_VALUE
  }

  return convertToLocale({
    amount: parsedAmount,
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

const PAID_PAYMENT_STATUSES = new Set(["captured", "paid", "completed"])
const SAFE_FULFILLMENT_STATUSES = new Set([
  "not_fulfilled",
  "unfulfilled",
  "pending",
])
const UNSAFE_FULFILLMENT_STATUSES = new Set([
  "fulfilled",
  "partially_fulfilled",
  "shipped",
  "partially_shipped",
  "delivered",
  "canceled",
])

const hasCapturedPayment = (order: AccountOrder) =>
  order.payment_collections?.some((collection) =>
    collection.payments?.some(
      (payment) =>
        Boolean(payment.captured_at) ||
        Number(payment.captured_amount ?? 0) > 0,
    ),
  ) ?? false

export const isOrderCancelableToWallet = (order: AccountOrder) => {
  if (!order.id || order.status === "canceled") {
    return false
  }

  const fulfillmentStatus = order.fulfillment_status

  if (!fulfillmentStatus || UNSAFE_FULFILLMENT_STATUSES.has(fulfillmentStatus)) {
    return false
  }

  if (!SAFE_FULFILLMENT_STATUSES.has(fulfillmentStatus)) {
    return false
  }

  const paymentStatus = order.payment_status
  const isPaid =
    Boolean(paymentStatus && PAID_PAYMENT_STATUSES.has(paymentStatus)) ||
    hasCapturedPayment(order)

  if (!isPaid) {
    return false
  }

  return typeof order.total === "number" && order.total > 0
}
