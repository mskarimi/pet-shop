import { useTranslate } from "@lib/i18n/client"

import type { AccountOrder } from "../../types"
import { EMPTY_ORDER_VALUE, formatOrderAmount } from "../../utils"
import { DetailBox } from "./detail-box"
import {
  formatPaymentDate,
  formatPaymentProvider,
  getPrimaryPayment,
} from "./utils"

type PaymentSectionProps = {
  order: AccountOrder
}

export function PaymentSection({ order }: PaymentSectionProps) {
  const { t } = useTranslate("common")
  const payment = getPrimaryPayment(order)

  return (
    <section className="mt-6" aria-labelledby="order-payment-title">
      <h3
        id="order-payment-title"
        className="text-base font-black text-slate-950"
      >
        {t("orders.details.paymentTitle")}
      </h3>
      <dl className="mt-3 grid gap-3 rounded-2xl border border-slate-100 bg-white p-4 text-sm sm:grid-cols-2">
        <DetailBox
          label={t("orders.details.paymentMethod")}
          value={formatPaymentProvider(payment)}
        />
        <DetailBox
          label={t("orders.details.paymentAmount")}
          value={
            payment
              ? formatOrderAmount(order, payment.amount)
              : EMPTY_ORDER_VALUE
          }
        />
        <DetailBox
          label={t("orders.details.paymentDate")}
          value={formatPaymentDate(payment)}
        />
        <DetailBox
          label={t("orders.details.paymentReference")}
          value={payment?.id ?? EMPTY_ORDER_VALUE}
        />
      </dl>
    </section>
  )
}
