import { useTranslate } from "@lib/i18n/client"

import type { AccountOrder } from "../../types"
import { formatOrderAmount, formatOrderTotal } from "../../utils"
import { DetailRow } from "./detail-box"

type TotalsSectionProps = {
  order: AccountOrder
}

export function TotalsSection({ order }: TotalsSectionProps) {
  const { t } = useTranslate("common")
  const hasDiscount = Boolean(order.discount_total)

  return (
    <section className="mt-6" aria-labelledby="order-totals-title">
      <h3
        id="order-totals-title"
        className="text-base font-black text-slate-950"
      >
        {t("orders.details.totalsTitle")}
      </h3>
      <dl className="mt-3 rounded-2xl border border-slate-100 bg-slate-50 p-4 text-sm">
        <DetailRow
          label={t("orders.details.subtotal")}
          value={formatOrderAmount(order, order.subtotal)}
        />
        {hasDiscount ? (
          <DetailRow
            label={t("orders.details.discount")}
            value={formatOrderAmount(order, order.discount_total)}
            negative
          />
        ) : null}
        <DetailRow
          label={t("orders.details.tax")}
          value={formatOrderAmount(order, order.tax_total)}
        />
        <DetailRow
          label={t("orders.details.total")}
          value={formatOrderTotal(order)}
          emphasized
        />
      </dl>
    </section>
  )
}
