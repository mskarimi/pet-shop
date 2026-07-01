import type { OrderStatusTone } from "../types"

export const ORDERS_PAGE_SIZE = 20

export const ORDER_PREVIEW_ITEM_LIMIT = 4

export const ORDER_STATUS_TONES: Record<string, OrderStatusTone> = {
  pending: "amber",
  payment_pending: "amber",
  awaiting: "amber",
  not_paid: "amber",
  authorized: "amber",
  captured: "emerald",
  paid: "emerald",
  fulfilled: "emerald",
  not_fulfilled: "amber",
  partially_fulfilled: "amber",
  shipped: "emerald",
  delivered: "emerald",
  completed: "emerald",
  canceled: "rose",
  archived: "slate",
  requires_action: "amber",
  payment_failed: "rose",
  refunded: "slate",
  partially_refunded: "slate",
} as const
