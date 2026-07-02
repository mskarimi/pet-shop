import { useTranslate } from "@lib/i18n/client"
import Thumbnail from "@views/product/components/thumbnail"

import type { AccountOrder, AccountOrderLineItem } from "../../types"
import { formatOrderAmount } from "../../utils"
import { DetailBox } from "./detail-box"
import { getVariantOptions } from "./utils"

type ItemsSectionProps = {
  order: AccountOrder
}

export function ItemsSection({ order }: ItemsSectionProps) {
  const { t } = useTranslate("common")

  return (
    <section className="mt-6" aria-labelledby="order-items-title">
      <div className="flex items-center justify-between gap-4">
        <h3
          id="order-items-title"
          className="text-base font-black text-slate-950"
        >
          {t("orders.details.itemsTitle")}
        </h3>
        <span className="text-xs font-bold text-slate-500">
          {t("orders.card.productCount", {
            count: order.items?.length ?? 0,
          })}
        </span>
      </div>

      {order.items?.length ? (
        <ul className="mt-3 space-y-3">
          {order.items.map((item) => (
            <OrderDetailItem key={item.id} item={item} order={order} />
          ))}
        </ul>
      ) : (
        <p className="mt-3 rounded-2xl bg-slate-50 p-4 text-sm font-semibold text-slate-500">
          {t("orders.card.noItems")}
        </p>
      )}
    </section>
  )
}

function OrderDetailItem({
  item,
  order,
}: {
  item: AccountOrderLineItem
  order: AccountOrder
}) {
  const { t } = useTranslate("common")
  const title = item.product_title ?? item.title ?? t("orders.details.product")
  const options = getVariantOptions(item)

  return (
    <li className="rounded-2xl border border-slate-100 bg-white p-3">
      <div className="grid grid-cols-[4.5rem_1fr] gap-3">
        <Thumbnail
          thumbnail={item.thumbnail}
          images={[]}
          size="square"
          className="rounded-2xl bg-slate-50 p-0 shadow-none"
        />
        <div className="min-w-0">
          <p className="line-clamp-2 text-sm font-black leading-6 text-slate-950">
            {title}
          </p>
          {options ? (
            <p className="mt-1 text-xs font-semibold leading-5 text-slate-500">
              {options}
            </p>
          ) : null}
          <dl className="mt-3 grid gap-2 text-xs text-slate-600 small:grid-cols-3">
            <DetailBox
              label={t("orders.details.quantity")}
              value={String(item.quantity)}
            />
            <DetailBox
              label={t("orders.details.unitPrice")}
              value={formatOrderAmount(order, item.unit_price)}
            />
            <DetailBox
              label={t("orders.details.lineTotal")}
              value={formatOrderAmount(
                order,
                item.total ?? item.unit_price * item.quantity,
              )}
            />
          </dl>
        </div>
      </div>
    </li>
  )
}
