import { apiGet, ApiRequestOptions } from "@lib/api"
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
}
