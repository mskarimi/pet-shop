import { apiGet, apiPost, ApiRequestOptions } from "@lib/api"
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
}
