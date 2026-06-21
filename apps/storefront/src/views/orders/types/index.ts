import type { HttpTypes } from "@medusajs/types"

export type AccountOrder = HttpTypes.StoreOrder

export type AccountOrderLineItem = NonNullable<AccountOrder["items"]>[number]

export type OrderStatusTone = "emerald" | "amber" | "rose" | "slate"

export type OrderStatusConfig = {
  label: string
  tone: OrderStatusTone
}
