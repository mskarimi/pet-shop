import { apiDelete, apiGet, apiPost, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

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
