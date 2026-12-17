import { Badge, DialogDescription, DialogTitle } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"

import type { AccountOrder } from "../../types"
import {
  formatOrderDate,
  getOrderDisplayNumber,
  getOrderStatusConfig,
} from "../../utils"
import { isOrderPaymentUnpaid } from "./utils"

type OrderDetailsHeaderProps = {
  order: AccountOrder
}

export function OrderDetailsHeader({ order }: OrderDetailsHeaderProps) {
  const { t } = useTranslate("common")
  const orderStatus = getOrderStatusConfig(order, t)
  const isUnpaid = isOrderPaymentUnpaid(order)

  return (
    <div className="border-b border-slate-100 bg-slate-50 px-5 py-5 text-right small:px-6">
      <div className="flex flex-wrap items-center gap-3">
        <DialogTitle className="text-2xl font-black tracking-tight text-slate-950">
          {t("orders.details.title", {
            number: getOrderDisplayNumber(order),
          })}
        </DialogTitle>
        <DialogDescription className="m-0 rounded-full bg-white px-3 py-1 text-sm font-semibold text-slate-500 ring-1 ring-slate-200">
          {formatOrderDate(order.created_at)}
        </DialogDescription>
        <Badge variant={orderStatus.tone}>{orderStatus.label}</Badge>
        {isUnpaid ? (
          <Badge variant="rose" data-testid="order-payment-status-badge">
            {t("orders.status.not_paid")}
          </Badge>
        ) : null}
      </div>
    </div>
  )
}
