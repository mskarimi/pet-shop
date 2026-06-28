import { cartService } from "@services/carts"
import { fulfillmentService } from "@services/fulfillment"
import { paymentService } from "@services/payment"
import type { HttpTypes } from "@medusajs/types"

export type ApplyCheckoutAddressResult = {
  error?: string
}

export const CHECKOUT_CART_FIELDS =
  "*items, *region, *items.product, *items.variant, *items.thumbnail, *items.metadata, +items.total, *promotions, +shipping_methods.name, *payment_collection, *payment_collection.payment_sessions"

const addressToCartAddress = (
  address: HttpTypes.StoreCustomerAddress,
): NonNullable<HttpTypes.StoreUpdateCart["shipping_address"]> => ({
  first_name: address.first_name ?? "",
  last_name: address.last_name ?? "",
  address_1: address.address_1 ?? "",
  address_2: address.address_2 ?? "",
  company: address.company ?? "",
  postal_code: address.postal_code ?? "",
  city: address.city ?? "",
  country_code: address.country_code ?? "ir",
  province: address.province ?? "",
  phone: address.phone ?? "",
})

export async function applyCheckoutAddress(
  cartId: string,
  address: HttpTypes.StoreCustomerAddress,
  email?: string | null,
): Promise<ApplyCheckoutAddressResult> {
  try {
    const cartAddress = addressToCartAddress(address)

    await cartService.update(cartId, {
      shipping_address: cartAddress,
      billing_address: cartAddress,
      email: email ?? undefined,
    })

    return {}
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Unable to apply address",
    }
  }
}

export const listCheckoutShippingOptions = (cartId: string) =>
  fulfillmentService.listShippingOptions({ cart_id: cartId })

export const setCheckoutShippingMethod = (
  cartId: string,
  shippingMethodId: string,
) => cartService.addShippingMethod(cartId, { option_id: shippingMethodId })

export const retrieveCheckoutCart = (cartId: string) =>
  cartService
    .retrieve(cartId, { fields: CHECKOUT_CART_FIELDS })
    .then(({ cart }) => cart)

export const initiateCheckoutPaymentSession = (
  paymentCollectionId: string,
  data: HttpTypes.StoreInitializePaymentSession,
) => paymentService.initiatePaymentSession(paymentCollectionId, data)
