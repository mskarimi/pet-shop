import { useTranslate } from "@lib/i18n/client"

import type { AccountOrder } from "../../types"
import { EMPTY_ORDER_VALUE, formatOrderAmount } from "../../utils"
import { DetailBox } from "./detail-box"
import {
  formatOrderPaymentAmount,
  formatOrderPaymentDate,
  getOrderPaymentInfo,
  getPaymentMethodLabel,
  isOrderPaymentUnpaid,
} from "./utils"

type PaymentSectionProps = {
  order: AccountOrder
}

const hasDisplayValue = (value?: string | null) =>
  Boolean(value && value !== EMPTY_ORDER_VALUE)

export function PaymentSection({ order }: PaymentSectionProps) {
  const { t } = useTranslate("common")
  if (isOrderPaymentUnpaid(order)) {
    return (
      <section className="mt-6" aria-labelledby="order-payment-title" data-testid="order-payment-section">
        <h3
          id="order-payment-title"
          className="text-base font-black text-slate-950"
        >
          {t("orders.details.paymentTitle")}
        </h3>
        <dl className="mt-3 grid gap-3 rounded-2xl border border-slate-100 bg-white p-4 text-sm sm:grid-cols-2">
          <div data-testid="order-payment-status">
            <DetailBox
              label={t("orders.details.paymentStatus")}
              value={t("orders.status.not_paid")}
            />
          </div>
        </dl>
        <p
          className="mt-3 rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold leading-7 text-rose-700"
          data-testid="order-payment-unpaid-notice"
        >
          {t("orders.details.unpaidNotice")}
        </p>
      </section>
    )
  }

  const paymentInfo = getOrderPaymentInfo(order)

  if (!paymentInfo) {
    return null
  }

  const rows = [
    {
      label: t("orders.details.paymentMethod"),
      value: getPaymentMethodLabel(paymentInfo, {
        wallet: t("orders.details.paymentWallet"),
        gatewayFallback: t("orders.details.paymentGateway"),
      }),
    },
    // {
    //   label: t("orders.details.paymentType"),
    //   value:
    //     paymentInfo.type === "wallet"
    //       ? t("orders.details.paymentWallet")
    //       : paymentInfo.provider,
    // },
    {
      label: t("orders.details.paymentAmount"),
      value:
        paymentInfo.amount === null || paymentInfo.amount === undefined
          ? null
          : formatOrderPaymentAmount(
              order,
              paymentInfo.amount,
              formatOrderAmount,
            ),
    },
    {
      label: t("orders.details.paymentDate"),
      value: formatOrderPaymentDate(paymentInfo.paidAt),
    },
    {
      label: t("orders.details.paymentTransactionId"),
      value: paymentInfo.transactionId,
    },
    {
      label: t("orders.details.paymentReference"),
      value: paymentInfo.paymentReference ?? paymentInfo.reference,
    },
    // {
    //   label: t("orders.details.paymentProvider"),
    //   value: paymentInfo.provider,
    // },
    {
      label: t("orders.details.paymentProviderId"),
      value: paymentInfo.providerId,
    },
  ].filter((row) => hasDisplayValue(row.value))

  if (!rows.length) {
    return null
  }

  return (
    <section className="mt-6" aria-labelledby="order-payment-title">
      <h3
        id="order-payment-title"
        className="text-base font-black text-slate-950"
      >
        {t("orders.details.paymentTitle")}
      </h3>
      <dl className="mt-3 grid gap-3 rounded-2xl border border-slate-100 bg-white p-4 text-sm sm:grid-cols-2">
        {rows.map((row) => (
          <DetailBox key={row.label} label={row.label} value={row.value} />
        ))}
      </dl>
    </section>
  )
}
