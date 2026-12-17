"use client"

import { Badge, Button } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { cn } from "@lib/utils"
import Thumbnail from "@components/ui/product-thumbnail"

import { ORDER_PREVIEW_ITEM_LIMIT } from "../constants"
import type { AccountOrder, AccountOrderLineItem } from "../types"
import {
  formatOrderAmount,
  formatOrderDate,
  formatOrderTotal,
  getOrderDisplayNumber,
  getOrderProductCount,
  getOrderStatusConfig,
} from "../utils"
import { CancelOrderButton } from "./cancel-order-button"
import { getVariantOptions, isOrderPaymentUnpaid } from "./order-details-dialog/utils"

type OrderCardProps = {
  order: AccountOrder
  onViewDetails: (order: AccountOrder) => void
}

export function OrderCard({ order, onViewDetails }: OrderCardProps) {
  const { t } = useTranslate("common")
  const status = getOrderStatusConfig(order, t)
  const isUnpaid = isOrderPaymentUnpaid(order)
  const productCount = getOrderProductCount(order)
  const previewItems = order.items?.slice(0, ORDER_PREVIEW_ITEM_LIMIT) ?? []
  const remainingProducts = Math.max(productCount - previewItems.length, 0)

  return (
    <article
      className="overflow-hidden rounded-3xl border border-slate-200/70 bg-white"
      data-testid="order-card"
    >
      <div className="p-5 sm:p-6">
        <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
          <h2 className="min-w-0 flex flex-wrap items-center gap-2 mb-4 text-2xl font-black tracking-tight text-slate-950">
            <span className="text-slate-500">{t("orders.card.order")}</span>{" "}
            <span data-testid="order-display-id">
              {getOrderDisplayNumber(order)}
            </span>
            <Badge variant={status.tone}>{status.label}</Badge>
            {isUnpaid ? (
              <Badge variant="rose" data-testid="order-payment-status-badge">
                {t("orders.status.not_paid")}
              </Badge>
            ) : null}
            <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-500 ring-1 ring-slate-200">
              {formatOrderDate(order.created_at)}
            </span>
          </h2>

          <div className="rounded-2xl bg-slate-50 px-5 py-4 text-right ring-1 ring-slate-100 md:min-w-44">
            <p className="text-xs font-bold text-slate-500">
              {t("orders.card.total")}
            </p>
            <p
              className="mt-1 text-xl font-black text-emerald-600"
              data-testid="order-amount"
            >
              {formatOrderTotal(order)}
            </p>
          </div>
        </div>

        {previewItems.length ? (
          <div className="mt-5 grid grid-cols-1 min-[540px]:grid-cols-2 gap-4 md:grid-cols-2">
            {previewItems.map((item, index) => (
              <OrderPreviewItem
                key={item.id}
                item={item}
                order={order}
                rotate={index % 2 === 0 ? "right" : "left"}
              />
            ))}
            {remainingProducts > 0 ? (
              <div className="grid min-h-24 place-items-center rounded-[1.35rem] border-2 border-dashed border-emerald-300 bg-emerald-50 p-4 text-center text-sm font-black text-emerald-700 shadow-[4px_4px_0_rgba(16,185,129,0.16)]">
                {t("orders.card.moreProducts", { count: remainingProducts })}
              </div>
            ) : null}
          </div>
        ) : (
          <p className="mt-5 rounded-2xl bg-slate-50 p-4 text-sm font-semibold text-slate-500">
            {t("orders.card.noItems")}
          </p>
        )}

        <div className="mt-6 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-semibold leading-6 text-slate-500">
            {t("orders.card.supportHint")}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <CancelOrderButton order={order} className="w-full sm:w-auto" />
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => onViewDetails(order)}
              data-testid="order-details-button"
            >
              {t("orders.card.details")}
            </Button>
          </div>
        </div>
      </div>
    </article>
  )
}

type OrderPreviewItemProps = {
  item: AccountOrderLineItem
  order: AccountOrder
  rotate: "left" | "right"
}

function OrderPreviewItem({ item, order, rotate }: OrderPreviewItemProps) {
  const { t } = useTranslate("common")
  const itemTitle = item.product_title ?? item.title
  const options = getVariantOptions(item)
  const itemTotal = item.total ?? item.unit_price * item.quantity

  return (
    <div
      className={cn(
        "relative flex min-w-0 flex-col overflow-visible rounded-[1.35rem] border-2 border-slate-900/10 bg-white p-3 shadow-[4px_4px_0_rgba(15,23,42,0.08)]",
        "before:pointer-events-none before:absolute before:inset-1 before:rounded-[1.1rem] before:border before:border-dashed before:border-slate-200",
        "sm:flex-row sm:gap-3",
        rotate === "right" ? "rotate-[0.35deg]" : "-rotate-[0.35deg]",
      )}
      data-testid="order-item"
    >
      <div className="relative z-10 aspect-square w-full shrink-0 overflow-hidden rounded-2xl bg-slate-50 sm:h-20 sm:w-20">
        <Thumbnail
          thumbnail={item.thumbnail}
          images={[]}
          size="square"
          className="h-full rounded-2xl bg-slate-50 p-0 shadow-none"
        />
      </div>
      <div className="relative z-10 flex min-w-0 flex-1 flex-col gap-3 pt-3 sm:flex-row sm:items-center sm:justify-between sm:pt-0">
        <div className="flex min-w-0 items-start justify-between gap-3 sm:block sm:flex-1">
          <p
            className="line-clamp-2 text-sm font-black leading-6 text-slate-950"
            data-testid="item-title"
            title={itemTitle ?? undefined}
          >
            {itemTitle}
          </p>
          {options ? (
            <p className="shrink-0 truncate text-left text-xs font-semibold text-slate-500 sm:mt-1 sm:text-right">
              {options}
            </p>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-2 text-left sm:shrink-0 sm:flex-col sm:items-end">
          <p className="w-fit rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700 ring-1 ring-emerald-100">
            {t("orders.card.quantity", { count: item.quantity })}
          </p>
          <p className="w-fit rounded-full bg-slate-50 px-3 py-1 text-xs font-black text-slate-700 ring-1 ring-slate-100">
            {formatOrderAmount(order, itemTotal)}
          </p>
        </div>
      </div>
    </div>
  )
}
