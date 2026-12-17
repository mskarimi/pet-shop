"use client"

import { cn } from "@lib/utils"
import { convertToLocale } from "@lib/util/money"

import { PaymentDetailRow } from "./payment-detail-row"
import { PaymentResultActions } from "./payment-result-actions"
import type { PaymentResultResponse, PaymentResultStatus } from "../types"

type PaymentResultCardProps = {
  status: PaymentResultStatus
  title: string
  description: string
  detailsTitle: string
  labels: {
    amount: string
    status: string
    provider: string
    trackingId: string
    storeTrackingId: string
    bankTrackingId: string
    bankTrackingPending: string
    paymentReview: string
    referenceId: string
    orderId: string
    retry: string
    viewOrder: string
    backToCheckout: string
    viewCart: string
    goHome: string
    statusValues: Record<PaymentResultStatus, string>
  }
  result?: PaymentResultResponse
  onRetry?: () => void
  showRecoveryActions?: boolean
}

const statusStyles: Record<
  PaymentResultStatus,
  { icon: string; className: string; panel: string }
> = {
  success: {
    icon: "✓",
    className: "bg-emerald-100 text-emerald-700 ring-emerald-200",
    panel: "from-emerald-50 via-white to-white",
  },
  failed: {
    icon: "×",
    className: "bg-rose-100 text-rose-700 ring-rose-200",
    panel: "from-rose-50 via-white to-white",
  },
  canceled: {
    icon: "!",
    className: "bg-amber-100 text-amber-700 ring-amber-200",
    panel: "from-amber-50 via-white to-white",
  },
  expired: {
    icon: "⌛",
    className: "bg-orange-100 text-orange-700 ring-orange-200",
    panel: "from-orange-50 via-white to-white",
  },
  wallet_credited: {
    icon: "✓",
    className: "bg-emerald-100 text-emerald-700 ring-emerald-200",
    panel: "from-emerald-50 via-white to-white",
  },
  review: {
    icon: "!",
    className: "bg-amber-100 text-amber-700 ring-amber-200",
    panel: "from-amber-50 via-white to-white",
  },
  unpaid: {
    icon: "×",
    className: "bg-rose-100 text-rose-700 ring-rose-200",
    panel: "from-rose-50 via-white to-white",
  },
  pending: {
    icon: "…",
    className: "bg-sky-100 text-sky-700 ring-sky-200",
    panel: "from-sky-50 via-white to-white",
  },
  unknown: {
    icon: "؟",
    className: "bg-slate-100 text-slate-700 ring-slate-200",
    panel: "from-slate-50 via-white to-white",
  },
}

export function PaymentResultCard({
  status,
  title,
  description,
  detailsTitle,
  labels,
  result,
  onRetry,
  showRecoveryActions,
}: PaymentResultCardProps) {
  const payment = result?.payment
  const details = [
    payment?.amount !== undefined && payment.amount !== null
      ? {
          label: labels.amount,
          value: convertToLocale({
            amount: payment.amount,
            currency_code: payment.currency_code ?? "irr",
          }),
        }
      : null,
    { label: labels.status, value: labels.statusValues[status] },
    payment?.provider
      ? { label: labels.provider, value: payment.provider }
      : null,
    result?.tracking_id
      ? { label: labels.storeTrackingId, value: result.tracking_id }
      : payment?.tracking_id
        ? { label: labels.trackingId, value: payment.tracking_id }
        : null,
    result?.tracking_id
      ? { label: labels.bankTrackingId, value: result.bank_tracking_id?.trim() || labels.bankTrackingPending }
      : null,
    payment?.reference_id
      ? { label: labels.referenceId, value: payment.reference_id }
      : null,
    payment?.order_id
      ? { label: labels.orderId, value: payment.order_id }
      : null,
  ].filter((item): item is { label: string; value: string } => Boolean(item))

  const styles = statusStyles[status]

  return (
    <section className="overflow-hidden rounded-[2rem] bg-white shadow-xl shadow-slate-200/70 ring-1 ring-slate-100">
      <div
        className={cn(
          "bg-gradient-to-l p-6 text-center small:p-8",
          styles.panel,
        )}
      >
        <div
          className={cn(
            "mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-full text-4xl font-black ring-8",
            styles.className,
          )}
          aria-hidden="true"
        >
          {styles.icon}
        </div>
        <h1 className="text-2xl font-black tracking-tight text-slate-950 small:text-3xl">
          {title}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm font-medium leading-7 text-slate-600 small:text-base">
          {description}
        </p>
      </div>

      <div className="space-y-6 p-5 small:p-7">
        {details.length ? (
          <div className="rounded-3xl border border-slate-100 bg-slate-50/70 p-4">
            <h2 className="mb-2 text-base font-black text-slate-950">
              {detailsTitle}
            </h2>
            <dl>
              {details.map((detail) => (
                <PaymentDetailRow key={detail.label} {...detail} />
              ))}
            </dl>
          </div>
        ) : null}

        {status === "success" && result?.payment_review_required && (
          <p role="status" className="text-sm font-bold text-amber-900">
            {labels.paymentReview}
          </p>
        )}

        <PaymentResultActions
          status={status}
          orderId={payment?.order_id}
          onRetry={onRetry}
          retryLabel={labels.retry}
          viewOrderLabel={labels.viewOrder}
          backToCheckoutLabel={labels.backToCheckout}
          viewCartLabel={labels.viewCart}
          goHomeLabel={labels.goHome}
          showRecoveryActions={showRecoveryActions}
        />
      </div>
    </section>
  )
}
