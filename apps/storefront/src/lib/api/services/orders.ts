import { apiGet, apiPost, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export type CancelOrderToWalletResponse = {
  success: true
  order_id: string
  status: "completed"
  refund: {
    settlement_type: "store_credit"
    amount: number
    currency_code: string
  }
  store_credit?: {
    account_id?: string
    transaction_id?: string
  }
}

export type CancelOrderToWalletBody = {
  reason?: string
}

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
  cancelToWallet: (
    id: string,
    reason = "customer_request",
    config?: ApiRequestOptions,
  ) =>
    apiPost<CancelOrderToWalletResponse, CancelOrderToWalletBody>(
      `/store/orders/${id}/cancel-to-wallet`,
      { reason },
      config,
    ),
}

export const cancelOrderToWallet = (orderId: string, reason?: string) =>
  orderService.cancelToWallet(orderId, reason)
