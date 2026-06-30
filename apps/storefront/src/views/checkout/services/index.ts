import { cartService } from "@services/carts"
import { fulfillmentService } from "@services/fulfillment"
import { paymentService } from "@services/payment"
import type { HttpTypes } from "@medusajs/types"

export type ApplyCheckoutAddressResult = {
  error?: string
}

export const CHECKOUT_CART_FIELDS =
  "*items, *region, *items.product, *items.variant, *items.thumbnail, *items.metadata, +items.total, *promotions, +shipping_methods.name, *shipping_address, *payment_collection, *payment_collection.payment_sessions"

export const addressToCartAddress = (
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

export const hasRequiredShippingAddress = (
  cart?: Pick<HttpTypes.StoreCart, "shipping_address"> | null,
) =>
  Boolean(
    cart?.shipping_address?.city &&
    cart.shipping_address.province &&
    cart.shipping_address.country_code,
  )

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

export const createCheckoutPaymentCollection = (cartId: string) =>
  paymentService.createPaymentCollection(
    { cart_id: cartId },
    { params: { fields: "*payment_sessions" } },
  )

export const initiateCheckoutPaymentSession = (
  paymentCollectionId: string,
  data: HttpTypes.StoreInitializePaymentSession,
) =>
  paymentService.initiatePaymentSession(paymentCollectionId, data, {
    params: { fields: "*payment_sessions" },
  })

export type EnsurePaymentCollectionMessages = {
  paymentCollectionCreateFailed: string
}

export async function ensurePaymentCollection(
  cartId: string,
  messages: EnsurePaymentCollectionMessages,
  currentCart?: HttpTypes.StoreCart | null,
): Promise<HttpTypes.StorePaymentCollection> {
  const existingPaymentCollection = currentCart?.payment_collection

  if (existingPaymentCollection?.id) {
    return existingPaymentCollection
  }

  try {
    const response = await createCheckoutPaymentCollection(cartId)

    if (response.payment_collection?.id) {
      return response.payment_collection
    }

    const updatedCart = await retrieveCheckoutCart(cartId)

    if (updatedCart?.payment_collection?.id) {
      return updatedCart.payment_collection
    }
  } catch {
    // Throw the localized message below so checkout UI stays user-friendly.
  }

  throw new Error(messages.paymentCollectionCreateFailed)
}

export type EnsureFreeShippingMessages = {
  shippingAddressRequired: string
  shippingOptionsUnavailable: string
  freeShippingMethodNotFound: string
  shippingPreparationFailed: string
}

const getShippingOptionAmount = (
  option: HttpTypes.StoreCartShippingOption,
): number | null => {
  const calculatedAmount = option.calculated_price?.calculated_amount

  if (typeof calculatedAmount === "number") {
    return calculatedAmount
  }

  const amount = option.amount

  return typeof amount === "number" ? amount : null
}

export async function ensureFreeShippingMethod(
  cartId: string,
  messages: EnsureFreeShippingMessages,
  currentCart?: HttpTypes.StoreCart | null,
): Promise<HttpTypes.StoreCart> {
  const cart = currentCart ?? (await retrieveCheckoutCart(cartId))

  if (!cart) {
    throw new Error(messages.shippingPreparationFailed)
  }

  if (cart.shipping_methods?.length) {
    return cart
  }

  if (!hasRequiredShippingAddress(cart)) {
    throw new Error(messages.shippingAddressRequired)
  }

  const shippingOptionsResponse = await listCheckoutShippingOptions(cart.id)
  const shippingOptions = shippingOptionsResponse.shipping_options ?? []

  if (!shippingOptions.length) {
    throw new Error(messages.shippingOptionsUnavailable)
  }

  const freeShippingOption = shippingOptions.find(
    (option) => option.id && getShippingOptionAmount(option) === 0,
  )

  if (!freeShippingOption?.id) {
    throw new Error(messages.freeShippingMethodNotFound)
  }

  await setCheckoutShippingMethod(cart.id, freeShippingOption.id)

  const updatedCart = await retrieveCheckoutCart(cart.id)

  if (!updatedCart?.shipping_methods?.length) {
    throw new Error(messages.shippingPreparationFailed)
  }

  return updatedCart
}
