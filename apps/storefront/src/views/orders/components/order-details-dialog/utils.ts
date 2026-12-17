import type { AccountOrder, AccountOrderLineItem } from "../../types"
import { EMPTY_ORDER_VALUE, formatOrderDate } from "../../utils"
import type { formatOrderAmount } from "../../utils"

type OrderAddress = NonNullable<
  AccountOrder["shipping_address"] | AccountOrder["billing_address"]
>
type OrderMetadata = Record<string, unknown> | null | undefined

const trimValue = (value?: string | null) => value?.trim() ?? ""

const getStringValue = (...values: unknown[]) =>
  values
    .find(
      (value): value is string =>
        typeof value === "string" && value.trim().length > 0,
    )
    ?.trim() ?? null

const getMetadataString = (metadata: OrderMetadata, ...keys: string[]) => {
  if (!metadata || typeof metadata !== "object") {
    return null
  }

  return getStringValue(...keys.map((key) => metadata[key]))
}

export const formatOrderFullName = (
  firstName?: string | null,
  lastName?: string | null,
) => [trimValue(firstName), trimValue(lastName)].filter(Boolean).join(" ")

const getOrderMetadata = (order: AccountOrder): OrderMetadata =>
  (order as AccountOrder & { metadata?: OrderMetadata }).metadata

const getAddressMetadata = (address?: OrderAddress | null): OrderMetadata =>
  (address as (OrderAddress & { metadata?: OrderMetadata }) | null | undefined)
    ?.metadata

const getPreferredAddress = (order: AccountOrder) =>
  order.shipping_address ?? order.billing_address ?? null

export type OrderShippingInfo = {
  recipientName?: string
  phone?: string
  province?: string
  city?: string
  addressLine?: string
  postalCode?: string
}

export type OrderContactInfo = {
  customerName?: string
  phone?: string
}

export const formatOrderAddress = (info: OrderShippingInfo) =>
  [info.province, info.city, info.addressLine].filter(Boolean).join("، ")

export function getOrderShippingInfo(order: AccountOrder): OrderShippingInfo {
  const address = getPreferredAddress(order)
  const metadata = getAddressMetadata(address)
  const addressLine = [address?.address_1, address?.address_2]
    .map(trimValue)
    .filter(Boolean)
    .join("، ")

  return {
    recipientName:
      formatOrderFullName(address?.first_name, address?.last_name) || undefined,
    phone: getStringValue(address?.phone) ?? undefined,
    province:
      getStringValue(
        address?.province,
        getMetadataString(
          metadata,
          "province_name",
          "provinceName",
          "province_label",
        ),
      ) ?? undefined,
    city:
      getStringValue(
        address?.city,
        getMetadataString(metadata, "city_name", "cityName", "city_label"),
      ) ?? undefined,
    addressLine: addressLine || undefined,
    postalCode: getStringValue(address?.postal_code) ?? undefined,
  }
}

export function getOrderContactInfo(order: AccountOrder): OrderContactInfo {
  const address = getPreferredAddress(order)
  const orderMetadata = getOrderMetadata(order)

  return {
    customerName:
      formatOrderFullName(
        order.customer?.first_name,
        order.customer?.last_name,
      ) ||
      formatOrderFullName(address?.first_name, address?.last_name) ||
      undefined,
    phone:
      getStringValue(
        order.customer?.phone,
        address?.phone,
        getMetadataString(orderMetadata, "phone", "customer_phone"),
      ) ?? undefined,
  }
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
    created_at?: string | Date | null
    updated_at?: string | Date | null
    metadata?: OrderMetadata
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

type TimestampValue = string | Date | null | undefined

type PaymentWithGatewayData = Omit<OrderPayment, "captures"> & {
  data?: PaymentData | null
  raw_amount?: OrderAmountValue
  captures?: Array<{
    amount?: OrderAmountValue
    raw_amount?: OrderAmountValue
    created_at?: string | Date | null
  }>
}

const normalizeProviderLabel = (providerId?: string | null) => {
  const normalized =
    providerId?.replace(/^pp_/, "").replace(/_/g, " ").trim() ?? ""

  return normalized === "jibimo jibimo" || normalized === "jibimo"
    ? "جیبیمو"
    : normalized
}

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

const isValidTimestamp = (value: unknown): value is string | Date => {
  if (!(typeof value === "string" || value instanceof Date)) {
    return false
  }

  const parsedDate = new Date(value)

  return !Number.isNaN(parsedDate.getTime())
}

const firstValidTimestamp = (...values: unknown[]): string | Date | null =>
  values.find(isValidTimestamp) ?? null

const getPaymentDataTimestamp = (
  data: PaymentData | null | undefined,
  ...keys: string[]
) => {
  if (!data) {
    return null
  }

  return firstValidTimestamp(...keys.map((key) => data[key]))
}

const getCaptureDate = (payment: PaymentWithGatewayData) =>
  firstValidTimestamp(
    payment.captured_at,
    payment.captures?.find((capture) => isValidTimestamp(capture.created_at))
      ?.created_at,
    getPaymentDataTimestamp(
      payment.data,
      "captured_at",
      "paid_at",
      "verified_at",
      "completed_at",
    ),
    payment.updated_at,
    payment.created_at,
  )

const isStoreCreditReference = (value?: string | null) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  /store[-_\s]?credit|wallet|loyalty/i.test(value)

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

export function isOrderPaymentUnpaid(order: AccountOrder): boolean {
  const metadata = getOrderMetadata(order)
  const sepOutcome =
    metadata && typeof metadata.sep_payment_outcome === "object" && metadata.sep_payment_outcome !== null
      ? (metadata.sep_payment_outcome as Record<string, unknown>)
      : null
  if (sepOutcome?.status === "unpaid") {
    return true
  }

  return (order.payment_status as string | undefined) === "not_paid"
}

export function isOrderPaymentCaptured(order: AccountOrder) {
  if (isOrderPaymentUnpaid(order)) {
    return false
  }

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

export function isWalletPayment(order: AccountOrder) {
  return Boolean(getCreditLine(order))
}

export function isGatewayPayment(order: AccountOrder) {
  const payment = getPrimaryPayment(order)

  return Boolean(payment && !isWalletPayment(order))
}

export function getOrderPaymentDate(order: AccountOrder): string | Date | null {
  const payment = getPrimaryPayment(order)
  const creditLine = getCreditLine(order)

  if (payment && !creditLine) {
    return getCaptureDate(payment as PaymentWithGatewayData)
  }

  if (!creditLine) {
    return null
  }

  const walletPayment = payment as PaymentWithGatewayData | null
  const creditMetadata = creditLine.metadata

  return firstValidTimestamp(
    walletPayment?.captured_at,
    walletPayment?.created_at,
    getMetadataString(
      creditMetadata,
      "debited_at",
      "debit_created_at",
      "transaction_created_at",
      "paid_at",
      "captured_at",
    ),
    creditLine.created_at,
    creditLine.updated_at,
    walletPayment?.updated_at,
    (
      order as AccountOrder & {
        paid_at?: TimestampValue
        captured_at?: TimestampValue
      }
    ).paid_at,
    (
      order as AccountOrder & {
        paid_at?: TimestampValue
        captured_at?: TimestampValue
      }
    ).captured_at,
    order.created_at,
  )
}

export function formatOrderPaymentDate(
  value: string | Date | null | undefined,
) {
  return isValidTimestamp(value) ? formatOrderDate(value) : null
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

  return labels?.gatewayFallback ?? ""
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
      paidAt: getOrderPaymentDate(order),
      reference:
        creditLine.reference_id ?? creditLine.id ?? creditLine.reference,
    }
  }

  const gatewayPaymentInfo = getGatewayPaymentDisplayInfo(payment)

  return gatewayPaymentInfo
    ? { ...gatewayPaymentInfo, paidAt: getOrderPaymentDate(order) }
    : null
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
