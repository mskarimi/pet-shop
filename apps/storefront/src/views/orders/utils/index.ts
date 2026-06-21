import type { TFunction } from "i18next"

import { convertToLocale } from "@lib/util/money"

import { ORDER_STATUS_TONES } from "../constants"
import type { AccountOrder, OrderStatusConfig } from "../types"

export const getOrderDisplayNumber = (order: AccountOrder) =>
  order.display_id ? `#${order.display_id}` : order.id

export const getOrderItemCount = (order: AccountOrder) =>
  order.items?.reduce((total, item) => total + item.quantity, 0) ?? 0

export const getOrderProductCount = (order: AccountOrder) =>
  order.items?.length ?? 0

export const formatOrderDate = (date: string | Date) =>
  new Intl.DateTimeFormat("fa-IR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date(date))

export const formatOrderTotal = (order: AccountOrder) =>
  convertToLocale({
    amount: order.total,
    currency_code: order.currency_code,
  })

export const getOrderStatusConfig = (
  status: AccountOrder["status"] | null | undefined,
  t: TFunction,
): OrderStatusConfig => {
  const normalizedStatus = status || "pending"
  const knownStatusLabels: Record<string, string> = {
    pending: t("orders.status.pending"),
    completed: t("orders.status.completed"),
    canceled: t("orders.status.canceled"),
    archived: t("orders.status.archived"),
    requires_action: t("orders.status.requiresAction"),
  }

  return {
    label: knownStatusLabels[normalizedStatus] ?? normalizedStatus,
    tone: ORDER_STATUS_TONES[normalizedStatus] ?? "slate",
  }
}
