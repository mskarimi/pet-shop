import { apiDelete, apiGet, apiPost, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export type RefreshCartPricingResponse = {
  cart: HttpTypes.StoreCart
  quote_revision: string
  price_changed: boolean
}

export type CartQuoteConflictPayload = {
  type: "conflict"
  code: "cart_price_changed"
  message: string
  cart: HttpTypes.StoreCart
  quote_revision: string
  previous_total: number
  current_total: number
  currency_code: string
}

export const isCartQuoteConflictPayload = (
  value: unknown,
): value is CartQuoteConflictPayload => {
  if (!value || typeof value !== "object") {
    return false
  }
  const candidate = value as Partial<CartQuoteConflictPayload>
  return (
    candidate.code === "cart_price_changed" &&
    typeof candidate.quote_revision === "string" &&
    Boolean(candidate.cart && typeof candidate.cart === "object") &&
    typeof candidate.previous_total === "number" &&
    typeof candidate.current_total === "number"
  )
}

export const cartService = {
  retrieve: (
    id: string,
    params?: HttpTypes.FindParams,
    config?: ApiRequestOptions,
  ) =>
    apiGet<HttpTypes.StoreCartResponse>(`/store/carts/${id}`, {
      ...config,
      params,
    }),
  refreshPricing: (
    cartId: string,
    params?: HttpTypes.FindParams,
    config?: ApiRequestOptions,
  ) =>
    apiPost<RefreshCartPricingResponse, Record<string, never>>(
      `/store/carts/${encodeURIComponent(cartId)}/refresh-pricing`,
      {},
      {
        ...config,
        params,
      },
    ),
  update: (
    cartId: string,
    body: HttpTypes.StoreUpdateCart,
    config?: ApiRequestOptions,
  ) =>
    apiPost<HttpTypes.StoreCartResponse, HttpTypes.StoreUpdateCart>(
      `/store/carts/${cartId}`,
      body,
      config,
    ),
  addShippingMethod: (
    cartId: string,
    body: { option_id: string; data?: Record<string, unknown> },
    config?: ApiRequestOptions,
  ) =>
    apiPost<
      HttpTypes.StoreCartResponse,
      { option_id: string; data?: Record<string, unknown> }
    >(
      `/store/carts/${cartId}/shipping-methods`,
      body,
      config,
    ),
  updateLineItem: (
    cartId: string,
    lineId: string,
    body: { quantity: number },
    config?: ApiRequestOptions,
  ) =>
    apiPost<HttpTypes.StoreCartResponse, { quantity: number }>(
      `/store/carts/${cartId}/line-items/${lineId}`,
      body,
      config,
    ),
  deleteLineItem: (
    cartId: string,
    lineId: string,
    config?: ApiRequestOptions,
  ) =>
    apiDelete<HttpTypes.StoreCartResponse>(
      `/store/carts/${cartId}/line-items/${lineId}`,
      config,
    ),
  complete: (cartId: string, config?: ApiRequestOptions) =>
    apiPost<{
      type?: string
      cart?: HttpTypes.StoreCart
      order?: HttpTypes.StoreOrder
    }>(
      `/store/carts/${cartId}/complete`,
      {},
      config,
    ),
}
