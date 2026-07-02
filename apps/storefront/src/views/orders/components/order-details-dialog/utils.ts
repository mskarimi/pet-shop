import type { AccountOrder, AccountOrderLineItem } from "../../types"
import { EMPTY_ORDER_VALUE, formatOrderDate } from "../../utils"

export function formatCustomer(order: AccountOrder) {
  const address = order.shipping_address ?? order.billing_address
  const name = [address?.first_name, address?.last_name]
    .filter(Boolean)
    .join(" ")

  return name || order.email || EMPTY_ORDER_VALUE
}

export function getPrimaryPayment(order: AccountOrder) {
  return (
    order.payment_collections
      ?.flatMap((collection) => collection.payments ?? [])
      .find(Boolean) ?? null
  )
}

export function formatPaymentProvider(
  payment: ReturnType<typeof getPrimaryPayment>,
) {
  return payment?.provider_id?.replace(/^pp_/, "") ?? EMPTY_ORDER_VALUE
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
