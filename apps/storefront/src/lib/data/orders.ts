"use server"

import medusaError from "@lib/util/medusa-error"
import { orderService } from "@lib/api/services/orders"
import {
  CACHE_TAGS,
  getStoreRequestHeaders,
  revalidateCacheTag,
} from "./cookies"

export const retrieveOrder = async (id: string) => {
  const headers = await getStoreRequestHeaders()

  return orderService
    .retrieve(
      id,
      {
        fields:
          "id,display_id,created_at,original_total,subtotal,item_total,shipping_total,tax_total,credit_line_total,total,currency_code,status,payment_status,fulfillment_status,summary,*payment_collections,*payment_collections.payments,*credit_lines,*items,*items.metadata,*items.variant,*items.product",
      },
      { headers },
    )
    .then(({ order }) => order)
    .catch((err) => medusaError(err))
}

export const listOrders = async (
  limit: number = 10,
  offset: number = 0,
  filters?: Record<string, unknown>,
) => {
  const headers = await getStoreRequestHeaders()

  return orderService
    .list(
      {
        limit,
        offset,
        order: "-created_at",
        fields:
          "id,display_id,created_at,original_total,subtotal,item_total,shipping_total,tax_total,credit_line_total,total,currency_code,status,payment_status,fulfillment_status,summary,*payment_collections,*payment_collections.payments,*fulfillments,*items,+items.metadata,*items.variant,*items.product",
        ...filters,
      },
      { headers },
    )
    .catch((err) => medusaError(err))
}

export const cancelOrderToWallet = async (orderId: string, reason?: string) => {
  const headers = await getStoreRequestHeaders()

  return orderService
    .cancelToWallet(orderId, reason, { headers })
    .then(async (response) => {
      await revalidateCacheTag(CACHE_TAGS.orders)
      await revalidateCacheTag(CACHE_TAGS.customers)
      await revalidateCacheTag(CACHE_TAGS.wallet)

      return response
    })
    .catch((err) => medusaError(err))
}
