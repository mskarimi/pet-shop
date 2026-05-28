import { apiGet, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export type OrderListParams = {
  limit?: number
  offset?: number
  order?: string
  fields?: string
} & Record<string, unknown>

export const orderService = {
  retrieve: (
    id: string,
    params?: HttpTypes.FindParams,
    config?: ApiRequestOptions,
  ) =>
    apiGet<HttpTypes.StoreOrderResponse>(`/store/orders/${id}`, {
      ...config,
      params,
    }),
  list: (params?: OrderListParams, config?: ApiRequestOptions) =>
    apiGet<HttpTypes.StoreOrderListResponse>("/store/orders", {
      ...config,
      params,
    }),
}
