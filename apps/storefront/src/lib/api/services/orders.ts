import { apiGet, apiPost, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export const ORDER_DETAIL_FIELDS =
  "id,display_id,created_at,original_total,subtotal,item_total,shipping_total,tax_total,credit_line_total,total,currency_code,status,payment_status,fulfillment_status,summary,*customer,*shipping_address,*billing_address,+metadata,*payment_collections,*payment_collections.payments,*payment_collections.payments.captures,*credit_lines,+credit_lines.created_at,+credit_lines.updated_at,+credit_lines.metadata,*items,*items.metadata,*items.variant,*items.variant.options,*items.variant.options.option,*items.product"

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
      params: { fields: ORDER_DETAIL_FIELDS, ...params },
    }),
  list: (params?: OrderListParams, config?: ApiRequestOptions) =>
    apiGet<HttpTypes.StoreOrderListResponse>("/store/orders", {
      ...config,
      params,
    }),
  cancellationEligibility: (id: string, config?: ApiRequestOptions) =>
    apiGet<{ eligible: boolean }>(`/store/orders/${encodeURIComponent(id)}/cancel-to-wallet`, config),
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
