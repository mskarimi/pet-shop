import type { AccountOrder, AccountOrderLineItem } from "../../types"
import { EMPTY_ORDER_VALUE, formatOrderDate } from "../../utils"
import type { formatOrderAmount } from "../../utils"

const formatName = (firstName?: string | null, lastName?: string | null) =>
  [firstName, lastName]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(" ")

export function formatCustomer(order: AccountOrder) {
  const address = order.shipping_address ?? order.billing_address
  const customerName = formatName(
    order.customer?.first_name,
    order.customer?.last_name,
  )
  const addressName = formatName(address?.first_name, address?.last_name)

  return customerName || addressName || order.email || EMPTY_ORDER_VALUE
}

export function formatDeliveryAddress(order: AccountOrder) {
  const address = order.shipping_address ?? order.billing_address
  const streetLine = [address?.address_1, address?.address_2]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join("، ")
  const cityLine = [address?.city, address?.province]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join("، ")

  return [cityLine, streetLine].filter(Boolean).join("، ")
}

export function formatDeliveryPostalCode(order: AccountOrder) {
  const address = order.shipping_address ?? order.billing_address

  return address?.postal_code?.trim() ?? EMPTY_ORDER_VALUE
}

export function formatDeliveryPhone(order: AccountOrder) {
  const address = order.shipping_address ?? order.billing_address

  return address?.phone?.trim() ?? EMPTY_ORDER_VALUE
}

type OrderPaymentCollection = NonNullable<
  AccountOrder["payment_collections"]
>[number]
type OrderPayment = NonNullable<OrderPaymentCollection["payments"]>[number]
type OrderAmountValue = Parameters<typeof formatOrderAmount>[1]
type OrderWithCreditLines = AccountOrder & {
  credit_lines?: Array<{
    amount?: OrderAmountValue
    reference?: string | null
    reference_id?: string | null
    id?: string | null
  }>
  credit_line_total?: OrderAmountValue
}

export type OrderPaymentInfo = {
  methodLabel: string
  amount?: OrderAmountValue
  paidAt?: string | Date | null
  reference?: string | null
  provider?: string | null
  providerId?: string | null
  transactionId?: string | null
  paymentReference?: string | null
  type?: "wallet" | "gateway"
}

type PaymentData = Record<string, unknown>

type PaymentWithGatewayData = Omit<OrderPayment, "captures"> & {
  data?: PaymentData | null
  raw_amount?: OrderAmountValue
  captures?: Array<{
    amount?: OrderAmountValue
    raw_amount?: OrderAmountValue
    created_at?: string | Date | null
  }>
}

const hasValue = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0

const normalizeProviderLabel = (providerId?: string | null) => {
  const normalized =
    providerId?.replace(/^pp_/, "").replace(/_/g, " ").trim() ?? ""

  return normalized === "jibimo jibimo" || normalized === "jibimo"
    ? "جیبیمو"
    : normalized
}

const getStringValue = (...values: unknown[]) =>
  values.find(hasValue)?.trim() ?? null

const isPositiveAmount = (amount: OrderAmountValue) => {
  if (typeof amount === "number") {
    return Number.isFinite(amount) && amount > 0
  }

  if (typeof amount === "string") {
    const parsed = Number(amount.trim().replace(/,/g, ""))

    return Number.isFinite(parsed) && parsed > 0
  }

  return Boolean(amount)
}

const getCaptureAmount = (
  payment: PaymentWithGatewayData,
): OrderAmountValue => {
  const capture = payment.captures?.find((item) =>
    isPositiveAmount(item.raw_amount ?? item.amount),
  )

  return (
    capture?.raw_amount ??
    capture?.amount ??
    payment.captured_amount ??
    payment.amount
  )
}

const getCaptureDate = (payment: PaymentWithGatewayData) =>
  payment.captured_at ??
  payment.captures?.find((capture) => capture.created_at)?.created_at ??
  getStringValue(payment.data?.captured_at, payment.data?.verified_at) ??
  payment.created_at

const isStoreCreditReference = (value?: string | null) =>
  hasValue(value) && /store[-_\s]?credit|wallet|loyalty/i.test(value)

const getCreditLine = (order: AccountOrder) =>
  (order as OrderWithCreditLines).credit_lines?.find((creditLine) =>
    [creditLine.reference, creditLine.reference_id, creditLine.id].some(
      isStoreCreditReference,
    ),
  ) ?? null

const isPaymentCaptured = (payment: PaymentWithGatewayData) =>
  Boolean(
    payment.captured_at ||
    isPositiveAmount(payment.captured_amount) ||
    payment.captures?.some((capture) =>
      isPositiveAmount(capture.raw_amount ?? capture.amount),
    ) ||
    payment.data?.verify_status === "success" ||
    payment.data?.transaction_status === "success",
  )

export function isOrderPaymentCaptured(order: AccountOrder) {
  const paymentStatus = order.payment_status as string | undefined

  if (paymentStatus === "captured" || paymentStatus === "paid") {
    return true
  }

  return (
    order.payment_collections?.some((collection) =>
      Boolean(
        collection.status === "completed" ||
        collection.completed_at ||
        collection.captured_amount ||
        collection.payments?.some((payment) =>
          isPaymentCaptured(payment as PaymentWithGatewayData),
        ),
      ),
    ) ?? false
  )
}

export function getPrimaryPayment(order: AccountOrder): OrderPayment | null {
  return (
    order.payment_collections
      ?.flatMap((collection) => collection.payments ?? [])
      .find((payment) =>
        isPaymentCaptured(payment as PaymentWithGatewayData),
      ) ??
    order.payment_collections
      ?.flatMap((collection) => collection.payments ?? [])
      .find(Boolean) ??
    null
  )
}

export function getPaymentMethodLabel(
  paymentInfo: Pick<OrderPaymentInfo, "provider" | "type"> | null,
  labels?: { wallet?: string; gatewayFallback?: string },
) {
  if (!paymentInfo) {
    return ""
  }

  if (paymentInfo.type === "wallet") {
    return labels?.wallet ?? "پرداخت با کیف پول"
  }

  return paymentInfo.provider ?? labels?.gatewayFallback ?? ""
}

export function getGatewayPaymentDisplayInfo(
  payment: OrderPayment | null,
): OrderPaymentInfo | null {
  if (!payment || !isPaymentCaptured(payment as PaymentWithGatewayData)) {
    return null
  }

  const gatewayPayment = payment as PaymentWithGatewayData
  const data = gatewayPayment.data ?? {}
  const providerId = payment.provider_id ?? getStringValue(data.provider)
  const provider = normalizeProviderLabel(providerId)
  const transactionId = getStringValue(
    data.tracking_id,
    data.trx,
    data.transaction_id,
  )
  const paymentReference = getStringValue(
    data.reference_id,
    data.provider_reference,
    data.reference,
  )

  return {
    type: "gateway",
    methodLabel: provider,
    provider,
    providerId,
    amount: getCaptureAmount(gatewayPayment),
    paidAt: getCaptureDate(gatewayPayment),
    reference: transactionId ?? paymentReference ?? null,
    transactionId,
    paymentReference,
  }
}

export function getOrderPaymentInfo(
  order: AccountOrder,
): OrderPaymentInfo | null {
  if (!isOrderPaymentCaptured(order)) {
    return null
  }

  const payment = getPrimaryPayment(order)
  const creditLine = getCreditLine(order)
  const orderWithCreditLines = order as OrderWithCreditLines

  if (creditLine) {
    return {
      type: "wallet",
      methodLabel: "پرداخت با کیف پول",
      amount: creditLine.amount ?? orderWithCreditLines.credit_line_total,
      reference:
        creditLine.reference_id ?? creditLine.id ?? creditLine.reference,
    }
  }

  return getGatewayPaymentDisplayInfo(payment)
}

export function formatOrderPaymentAmount(
  order: AccountOrder,
  amount?: OrderAmountValue,
  formatter?: typeof formatOrderAmount,
) {
  return formatter ? formatter(order, amount) : EMPTY_ORDER_VALUE
}

export function formatPaymentProvider(
  payment: ReturnType<typeof getPrimaryPayment>,
) {
  return normalizeProviderLabel(payment?.provider_id) || EMPTY_ORDER_VALUE
}

export function formatPaymentDate(
  payment: ReturnType<typeof getPrimaryPayment>,
) {
  const paymentDate = payment?.captured_at ?? payment?.created_at

  return paymentDate ? formatOrderDate(paymentDate) : EMPTY_ORDER_VALUE
}

export function getVariantOptions(item: AccountOrderLineItem) {
  const optionValues = item.variant_option_values

  if (optionValues && Object.keys(optionValues).length) {
    return Object.values(optionValues).filter(Boolean).join(" / ")
  }

  if (item.variant?.options?.length) {
    return item.variant.options
      .map((option) => {
        const label = option.option?.title
        return label ? `${label}: ${option.value}` : option.value
      })
      .filter(Boolean)
      .join(" / ")
  }

  return item.variant_title ?? ""
}
