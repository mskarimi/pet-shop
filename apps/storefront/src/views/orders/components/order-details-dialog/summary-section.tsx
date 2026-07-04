import { useTranslate } from "@lib/i18n/client"

import type { AccountOrder } from "../../types"
import { DetailBox } from "./detail-box"
import {
  formatCustomer,
  formatDeliveryAddress,
  formatDeliveryPhone,
  formatDeliveryPostalCode,
} from "./utils"

type OrderSummarySectionProps = {
  order: AccountOrder
}

export function OrderSummarySection({ order }: OrderSummarySectionProps) {
  const { t } = useTranslate("common")

  return (
    <section aria-labelledby="order-details-summary-title">
      <h3
        id="order-details-summary-title"
        className="text-base font-black text-slate-950"
      >
        {t("orders.details.addressTitle")}
      </h3>
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
        <DetailBox
          label={t("orders.details.customer")}
          value={formatCustomer(order)}
        />
        <DetailBox
          label={t("orders.details.deliveryAddress")}
          value={formatDeliveryAddress(order)}
        />
        <DetailBox
          label={t("orders.details.postalCode")}
          value={formatDeliveryPostalCode(order)}
        />
        <DetailBox
          label={t("orders.details.phone")}
          value={formatDeliveryPhone(order)}
        />
      </dl>
    </section>
  )
}
