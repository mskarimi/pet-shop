import type { AccountOrder, AccountOrderLineItem } from "../../types"
import { EMPTY_ORDER_VALUE, formatOrderDate } from "../../utils"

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
