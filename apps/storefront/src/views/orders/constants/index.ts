import type { OrderStatusTone } from "../types"

export const ORDERS_PAGE_SIZE = 20

export const ORDER_PREVIEW_ITEM_LIMIT = 4

export const ORDER_STATUS_TONES: Record<string, OrderStatusTone> = {
  pending: "amber",
  completed: "emerald",
  canceled: "rose",
  archived: "slate",
  requires_action: "amber",
} as const
