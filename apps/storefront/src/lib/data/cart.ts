"use server"

import { sdk } from "@lib/config"
import medusaError from "@lib/util/medusa-error"
import { HttpTypes } from "@medusajs/types"
import { cartService } from "@lib/api/services/carts"
import type { RefreshCartPricingResponse } from "@lib/api/services/carts"
import { fulfillmentService } from "@lib/api/services/fulfillment"
import { redirect } from "next/navigation"
import {
  CACHE_TAGS,
  getCartId,
  getStoreRequestHeaders,
  removeCartId,
  revalidateCacheTag,
  setCartId,
} from "./cookies"
import { PERSIAN_LOCALE } from "@lib/constants"
import { getIranRegion } from "./regions"
import { ApiError } from "@lib/api"
import { DEFAULT_CART_FIELDS } from "./cart-fields"

type CartCompletionState = HttpTypes.StoreCart & {
  status?: string | null
}

type MedusaRequestError = {
  response?: {
    status?: number
    data?:
      | {
          message?: string
          error?: string
          code?: string
          type?: string
        }
      | string
  }
  status?: number
  message?: string
  code?: string
  type?: string
}

const CART_UNUSABLE_STATUSES = new Set([403, 404, 410])
const CART_UNUSABLE_MESSAGE_PATTERN =
  /\b(cart\b.*(completed|not found|does not exist|no longer|inactive|already completed)|completed\b.*cart)\b/i

const isCompletedCart = (cart?: HttpTypes.StoreCart | null) => {
  if (!cart) {
    return false
  }

  const completionState = cart as CartCompletionState

  return Boolean(
    completionState.completed_at || completionState.status === "completed",
  )
}

const isCartNoLongerUsableError = (error: unknown) => {
  if (error instanceof ApiError) {
    return Boolean(
      (error.status && CART_UNUSABLE_STATUSES.has(error.status)) ||
      CART_UNUSABLE_MESSAGE_PATTERN.test(error.message),
    )
  }

  if (!error || typeof error !== "object") {
    return false
  }

  const requestError = error as MedusaRequestError
  const responseData = requestError.response?.data
  const responseMessage =
    typeof responseData === "string"
      ? responseData
      : responseData?.message || responseData?.error
  const responseCode =
    typeof responseData === "object"
      ? responseData?.code || responseData?.type
      : undefined
  const status = requestError.response?.status ?? requestError.status
  const message = responseMessage || requestError.message || ""
  const code = responseCode || requestError.code || requestError.type || ""

  return Boolean(
    (status && CART_UNUSABLE_STATUSES.has(status)) ||
    CART_UNUSABLE_MESSAGE_PATTERN.test(message) ||
    CART_UNUSABLE_MESSAGE_PATTERN.test(code),
  )
}

export async function clearActiveCartIfMatching(expectedCartId: string) {
  if (!expectedCartId || (await getCartId()) !== expectedCartId) return false
  await clearActiveCart()
  return true
}

export async function clearActiveCart() {
  await removeCartId()
  await revalidateCacheTag(CACHE_TAGS.carts)
  await revalidateCacheTag(CACHE_TAGS.fulfillment)
  await revalidateCacheTag(CACHE_TAGS.orders)
}

/**
 * Retrieves a cart by its ID. If no ID is provided, it will use the cart ID from the cookies.
 * @param cartId - optional - The ID of the cart to retrieve.
 * @param fields
 * @returns The cart object if found, or null if not found.
 */
export async function retrieveCart(cartId?: string, fields?: string) {
  const id = cartId || (await getCartId())
  fields ??= DEFAULT_CART_FIELDS

  if (!id) {
    return null
  }

  const headers = await getStoreRequestHeaders()

  return await cartService
    .retrieve(
      id,
      {
        fields,
      },
      { headers },
    )
    .then(async ({ cart }) => {
      if (isCompletedCart(cart)) {
        await clearActiveCart()
        return null
      }

      return cart
    })
    .catch(async (error: unknown) => {
      if (isCartNoLongerUsableError(error)) {
        await clearActiveCart()
      }

      return null
    })
}

export type RefreshCartPricingActionResult =
  | ({ ok: true } & RefreshCartPricingResponse)
  | {
      ok: false
      status?: number
      code?: string
      message: string
      cleared?: boolean
    }

export async function refreshCartPricing(
  cartId?: string,
  fields?: string,
): Promise<RefreshCartPricingActionResult> {
  const id = cartId || (await getCartId())
  if (!id) {
    return { ok: false, status: 404, code: "cart_not_found", message: "" }
  }

  const headers = await getStoreRequestHeaders()

  try {
    const response = await cartService.refreshPricing(
      id,
      { fields: fields ?? DEFAULT_CART_FIELDS },
      { headers },
    )
    await revalidateCacheTag(CACHE_TAGS.carts)
    await revalidateCacheTag(CACHE_TAGS.fulfillment)

    return {
      ok: true,
      ...response,
    }
  } catch (error: unknown) {
    const apiError = error instanceof ApiError ? error : null
    const code = apiError?.code
    const status = apiError?.status
    const shouldClear =
      code === "cart_completed" || isCartNoLongerUsableError(error)

    if (shouldClear) {
      await clearActiveCart()
    }

    return {
      ok: false,
      status,
      code,
      message: apiError?.message || (error instanceof Error ? error.message : ""),
      cleared: shouldClear,
    }
  }
}

export async function getOrSetCart() {
  const region = await getIranRegion()

  if (!region) {
    throw new Error("Iran region is not configured in Medusa")
  }

  let cart = await retrieveCart(undefined, "id,region_id,completed_at")

  const headers = await getStoreRequestHeaders()

  if (!cart) {
    const cartResp = await sdk.store.cart.create(
      { region_id: region.id, locale: PERSIAN_LOCALE },
      {},
      headers,
    )
    cart = cartResp.cart

    await setCartId(cart.id)
    await revalidateCacheTag(CACHE_TAGS.carts)
  }

  if (cart && cart?.region_id !== region.id) {
    await sdk.store.cart.update(cart.id, { region_id: region.id }, {}, headers)
    await revalidateCacheTag(CACHE_TAGS.carts)
  }

  return cart
}

export async function updateCart(data: HttpTypes.StoreUpdateCart) {
  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("No existing cart found, please create one before updating")
  }

  const headers = await getStoreRequestHeaders()

  return sdk.store.cart
    .update(cartId, data, {}, headers)
    .then(async ({ cart }: { cart: HttpTypes.StoreCart }) => {
      await revalidateCacheTag(CACHE_TAGS.carts)
      await revalidateCacheTag(CACHE_TAGS.fulfillment)

      return cart
    })
    .catch(medusaError)
}

export async function addToCart({
  variantId,
  quantity,
}: {
  variantId: string
  quantity: number
  countryCode?: string
}) {
  if (!variantId) {
    throw new Error("Missing variant ID when adding to cart")
  }

  let cart = await getOrSetCart()

  if (!cart) {
    throw new Error("Error retrieving or creating cart")
  }

  const headers = await getStoreRequestHeaders()

  const createLineItem = async (cartId: string) => {
    await sdk.store.cart.createLineItem(
      cartId,
      {
        variant_id: variantId,
        quantity,
      },
      {},
      headers,
    )
  }

  try {
    await createLineItem(cart.id)
  } catch (error) {
    if (!isCartNoLongerUsableError(error)) {
      medusaError(error)
    }

    await clearActiveCart()
    cart = await getOrSetCart()

    if (!cart) {
      throw new Error("Error retrieving or creating cart")
    }

    await createLineItem(cart.id).catch(medusaError)
  }

  await revalidateCacheTag(CACHE_TAGS.carts)
  await revalidateCacheTag(CACHE_TAGS.fulfillment)
}

export async function updateLineItem({
  lineId,
  quantity,
}: {
  lineId: string
  quantity: number
}) {
  if (!lineId) {
    throw new Error("Missing lineItem ID when updating line item")
  }

  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("Missing cart ID when updating line item")
  }

  const headers = await getStoreRequestHeaders()

  await sdk.store.cart
    .updateLineItem(cartId, lineId, { quantity }, {}, headers)
    .then(async () => {
      await revalidateCacheTag(CACHE_TAGS.carts)
      await revalidateCacheTag(CACHE_TAGS.fulfillment)
    })
    .catch(medusaError)
}

export async function deleteLineItem(lineId: string) {
  if (!lineId) {
    throw new Error("Missing lineItem ID when deleting line item")
  }

  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("Missing cart ID when deleting line item")
  }

  const headers = await getStoreRequestHeaders()

  await sdk.store.cart
    .deleteLineItem(cartId, lineId, {}, headers)
    .then(async () => {
      await revalidateCacheTag(CACHE_TAGS.carts)
      await revalidateCacheTag(CACHE_TAGS.fulfillment)
    })
    .catch(medusaError)
}

export async function setShippingMethod({
  cartId,
  shippingMethodId,
}: {
  cartId: string
  shippingMethodId: string
}) {
  const headers = await getStoreRequestHeaders()

  return sdk.store.cart
    .addShippingMethod(cartId, { option_id: shippingMethodId }, {}, headers)
    .then(async () => {
      await revalidateCacheTag(CACHE_TAGS.carts)
    })
    .catch(medusaError)
}

export async function initiatePaymentSession(
  cart: HttpTypes.StoreCart,
  data: HttpTypes.StoreInitializePaymentSession,
) {
  const headers = await getStoreRequestHeaders()

  return sdk.store.payment
    .initiatePaymentSession(cart, data, {}, headers)
    .then(async (resp) => {
      await revalidateCacheTag(CACHE_TAGS.carts)
      return resp
    })
    .catch(medusaError)
}

export async function applyPromotions(codes: string[]) {
  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("No existing cart found")
  }

  const headers = await getStoreRequestHeaders()

  return sdk.store.cart
    .update(cartId, { promo_codes: codes }, {}, headers)
    .then(async () => {
      await revalidateCacheTag(CACHE_TAGS.carts)
      await revalidateCacheTag(CACHE_TAGS.fulfillment)
    })
    .catch(medusaError)
}

export async function applyGiftCard(_code: string) {
  // Gift card support is not implemented for this storefront.
}

export async function removeDiscount(_code: string) {
  // Discount removal is not implemented for this storefront.
}

export async function removeGiftCard(
  _codeToRemove: string,
  _giftCards: { code: string }[],
) {
  // Gift card removal is not implemented for this storefront.
}

export async function submitPromotionForm(
  currentState: unknown,
  formData: FormData,
) {
  const code = formData.get("code") as string
  try {
    await applyPromotions([code])
  } catch (e: unknown) {
    return e instanceof Error ? e.message : "An unknown error occurred"
  }
}

// TODO: Pass a POJO instead of a form entity here
export async function setAddresses(currentState: unknown, formData: FormData) {
  try {
    if (!formData) {
      throw new Error("No form data found when setting addresses")
    }
    const cartId = await getCartId()
    if (!cartId) {
      throw new Error("No existing cart found when setting addresses")
    }

    const getString = (key: string) => {
      const value = formData.get(key)
      return typeof value === "string" ? value : ""
    }

    const data: HttpTypes.StoreUpdateCart = {
      shipping_address: {
        first_name: getString("shipping_address.first_name"),
        last_name: getString("shipping_address.last_name"),
        address_1: getString("shipping_address.address_1"),
        address_2: "",
        company: getString("shipping_address.company"),
        postal_code: getString("shipping_address.postal_code"),
        city: getString("shipping_address.city"),
        country_code: getString("shipping_address.country_code"),
        province: getString("shipping_address.province"),
        phone: getString("shipping_address.phone"),
      },
      email: getString("email"),
    }

    const sameAsBilling = formData.get("same_as_billing")
    if (sameAsBilling === "on") data.billing_address = data.shipping_address

    if (sameAsBilling !== "on")
      data.billing_address = {
        first_name: getString("billing_address.first_name"),
        last_name: getString("billing_address.last_name"),
        address_1: getString("billing_address.address_1"),
        address_2: "",
        company: getString("billing_address.company"),
        postal_code: getString("billing_address.postal_code"),
        city: getString("billing_address.city"),
        country_code: getString("billing_address.country_code"),
        province: getString("billing_address.province"),
        phone: getString("billing_address.phone"),
      }
    await updateCart(data)
  } catch (e: unknown) {
    return e instanceof Error ? e.message : "An unknown error occurred"
  }

  redirect("/account/checkout")
}

/**
 * Places an order for a cart. If no cart ID is provided, it will use the cart ID from the cookies.
 * @param cartId - optional - The ID of the cart to place an order for.
 * @returns The cart object if the order was successful, or null if not.
 */
export async function placeOrder(cartId?: string) {
  const id = cartId || (await getCartId())

  if (!id) {
    throw new Error("No existing cart found when placing an order")
  }

  const headers = await getStoreRequestHeaders()

  const cartRes = await sdk.store.cart
    .complete(id, {}, headers)
    .then(async (cartRes) => {
      await revalidateCacheTag(CACHE_TAGS.carts)
      return cartRes
    })
    .catch(medusaError)

  if (cartRes?.type === "order") {
    await revalidateCacheTag(CACHE_TAGS.orders)

    await clearActiveCart()
    redirect("/account/orders")
  }

  return cartRes.cart
}

export async function listCartOptions() {
  const cartId = await getCartId()
  const headers = await getStoreRequestHeaders()
  return await fulfillmentService.listShippingOptions(
    { cart_id: cartId },
    { headers },
  )
}
