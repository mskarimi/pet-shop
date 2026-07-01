import { Badge, Button } from "@components/ui"
import { t } from "@lib/i18n"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import Thumbnail from "@views/product/components/thumbnail"

import { ORDER_PREVIEW_ITEM_LIMIT } from "../constants"
import type { AccountOrder } from "../types"
import {
  formatOrderDate,
  formatOrderTotal,
  getOrderDisplayNumber,
  getOrderItemCount,
  getOrderProductCount,
  getOrderStatusConfig,
} from "../utils"

type OrderCardProps = {
  order: AccountOrder
}

export function OrderCard({ order }: OrderCardProps) {
  const status = getOrderStatusConfig(order, t)
  const itemCount = getOrderItemCount(order)
  const productCount = getOrderProductCount(order)
  const previewItems = order.items?.slice(0, ORDER_PREVIEW_ITEM_LIMIT) ?? []
  const remainingProducts = Math.max(productCount - previewItems.length, 0)

  return (
    <article
      className="group overflow-hidden rounded-[2rem] border border-slate-100 bg-white shadow-sm shadow-slate-950/5 transition-all hover:-translate-y-0.5 hover:border-emerald-100 hover:shadow-xl hover:shadow-emerald-950/10"
      data-testid="order-card"
    >
      <div className="bg-gradient-to-br from-slate-50 via-white to-emerald-50/70 p-5 small:p-6">
        <div className="flex flex-col gap-5 small:flex-row small:items-start small:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={status.tone}>{status.label}</Badge>
              <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-500 ring-1 ring-slate-200">
                {formatOrderDate(order.created_at)}
              </span>
            </div>
            <h2 className="mt-3 text-2xl font-black tracking-tight text-slate-950">
              <span className="text-slate-500">{t("orders.card.order")}</span>{" "}
              <span data-testid="order-display-id">
                {getOrderDisplayNumber(order)}
              </span>
            </h2>
          </div>

          <div className="rounded-3xl bg-white px-5 py-4 text-right shadow-sm ring-1 ring-slate-100">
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
      </div>

      <div className="p-5 small:p-6">
        <dl className="grid gap-3 text-sm small:grid-cols-3">
          <OrderStat
            label={t("orders.card.date")}
            value={formatOrderDate(order.created_at)}
          />
          <OrderStat
            label={t("orders.card.items")}
            value={t("orders.card.itemCount", { count: itemCount })}
          />
          <OrderStat
            label={t("orders.card.products")}
            value={t("orders.card.productCount", { count: productCount })}
          />
        </dl>

        {previewItems.length ? (
          <div className="mt-5 grid grid-cols-2 gap-3 xsmall:grid-cols-4">
            {previewItems.map((item) => (
              <div
                key={item.id}
                className="rounded-3xl border border-slate-100 bg-slate-50 p-2"
                data-testid="order-item"
              >
                <Thumbnail
                  thumbnail={item.thumbnail}
                  images={[]}
                  size="square"
                  className="rounded-2xl bg-white p-0 shadow-none"
                />
                <div className="mt-2 min-w-0 px-1">
                  <p
                    className="truncate text-xs font-black text-slate-800"
                    data-testid="item-title"
                    title={item.title ?? undefined}
                  >
                    {item.title}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-slate-500">
                    {t("orders.card.quantity", { count: item.quantity })}
                  </p>
                </div>
              </div>
            ))}
            {remainingProducts > 0 ? (
              <div className="grid min-h-32 place-items-center rounded-3xl border border-dashed border-emerald-200 bg-emerald-50 p-4 text-center text-sm font-black text-emerald-700">
                {t("orders.card.moreProducts", { count: remainingProducts })}
              </div>
            ) : null}
          </div>
        ) : (
          <p className="mt-5 rounded-2xl bg-slate-50 p-4 text-sm font-semibold text-slate-500">
            {t("orders.card.noItems")}
          </p>
        )}

        <div className="mt-6 flex flex-col gap-3 border-t border-slate-100 pt-5 small:flex-row small:items-center small:justify-between">
          <p className="text-xs font-semibold leading-6 text-slate-500">
            {t("orders.card.supportHint")}
          </p>
          <Button asChild variant="outline" data-testid="order-details-link">
            <LocalizedClientLink
              href={`/apps/storefront/src/app/(main)/account/@dashboard/(settings)/orders/details/${order.id}`}
            >
              {t("orders.card.details")}
            </LocalizedClientLink>
          </Button>
        </div>
      </div>
    </article>
  )
}

type OrderStatProps = {
  label: string
  value: string
}

function OrderStat({ label, value }: OrderStatProps) {
  return (
    <div className="rounded-2xl bg-slate-50 px-4 py-3">
      <dt className="text-xs font-bold text-slate-500">{label}</dt>
      <dd className="mt-1 font-black text-slate-950">{value}</dd>
    </div>
  )
}
