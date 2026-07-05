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
  type?: "wallet" | "gateway"
}

const hasValue = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0

const normalizeProviderLabel = (providerId?: string | null) =>
  providerId?.replace(/^pp_/, "").replace(/_/g, " ").trim() ?? ""

const isStoreCreditReference = (value?: string | null) =>
  hasValue(value) && /store[-_\s]?credit|wallet|loyalty/i.test(value)

const getCreditLine = (order: AccountOrder) =>
  (order as OrderWithCreditLines).credit_lines?.find((creditLine) =>
    [creditLine.reference, creditLine.reference_id, creditLine.id].some(
      isStoreCreditReference,
    ),
  ) ?? null

export function isOrderPaymentCaptured(order: AccountOrder) {
  return order.payment_status === "captured"
}

export function getPrimaryPayment(order: AccountOrder): OrderPayment | null {
  return (
    order.payment_collections
      ?.flatMap((collection) => collection.payments ?? [])
      .find(Boolean) ?? null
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

  if (!payment) {
    return null
  }

  const provider = normalizeProviderLabel(payment.provider_id)

  return {
    type: "gateway",
    methodLabel: provider,
    provider,
    amount: payment.amount,
    paidAt: payment.captured_at ?? payment.created_at,
    reference: payment.id,
  }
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
