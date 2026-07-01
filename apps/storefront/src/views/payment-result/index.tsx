"use client"

import { useEffect, useMemo, useRef } from "react"

import { clearActiveCart } from "@lib/data/cart"
import { useTranslate } from "@lib/i18n/client"
import { clearActiveCartQueryState } from "@queries/cart-cache"
import { queryKeys } from "@queries/keys"
import { useQueryClient } from "@tanstack/react-query"

import { PaymentResultCard } from "./components/payment-result-card"
import { usePaymentResultQuery } from "./services/use-payment-result"
import type { PaymentResultStatus } from "./types"

type PaymentResultViewProps = {
  resultId?: string
}

const statuses: PaymentResultStatus[] = [
  "success",
  "failed",
  "canceled",
  "expired",
  "pending",
  "unknown",
]

const normalizeStatus = (status?: string): PaymentResultStatus =>
  statuses.includes(status as PaymentResultStatus)
    ? (status as PaymentResultStatus)
    : "unknown"

export function PaymentResultView({ resultId }: PaymentResultViewProps) {
  const { t } = useTranslate()
  const queryClient = useQueryClient()
  const query = usePaymentResultQuery(resultId)
  const clearedResultIdRef = useRef<string | null>(null)

  const labels = useMemo(
    () => ({
      amount: t("paymentResult.amount"),
      status: t("paymentResult.status"),
      provider: t("paymentResult.provider"),
      trackingId: t("paymentResult.trackingId"),
      referenceId: t("paymentResult.referenceId"),
      orderId: t("paymentResult.orderId"),
      retry: t("paymentResult.retry"),
      viewOrder: t("paymentResult.viewOrder"),
      backToCheckout: t("paymentResult.backToCheckout"),
      viewCart: t("paymentResult.viewCart"),
      goHome: t("paymentResult.goHome"),
      statusValues: {
        success: t("paymentResult.statusValues.success"),
        failed: t("paymentResult.statusValues.failed"),
        canceled: t("paymentResult.statusValues.canceled"),
        expired: t("paymentResult.statusValues.expired"),
        pending: t("paymentResult.statusValues.pending"),
        unknown: t("paymentResult.statusValues.unknown"),
      },
    }),
    [t],
  )

  useEffect(() => {
    const payment = query.data?.payment
    const orderId = payment?.order_id?.trim()
    const shouldClearCart =
      query.data?.status === "success" && Boolean(orderId) && Boolean(resultId)

    if (!shouldClearCart || clearedResultIdRef.current === resultId) {
      return
    }

    clearedResultIdRef.current = resultId ?? null

    void clearActiveCart()
      .then(() => clearActiveCartQueryState(queryClient))
      .catch(async () => {
        await queryClient.invalidateQueries({ queryKey: queryKeys.orders.all })
        clearedResultIdRef.current = null
      })
  }, [query.data?.payment, query.data?.status, queryClient, resultId])

  if (!resultId) {
    return (
      <main
        className="min-h-[70vh] bg-slate-50 px-4 py-10 small:py-16"
        dir="rtl"
      >
        <div className="mx-auto max-w-2xl">
          <PaymentResultCard
            status="unknown"
            title={t("paymentResult.unknownTitle")}
            description={t("paymentResult.missingResultId")}
            detailsTitle={t("paymentResult.paymentDetails")}
            labels={labels}
            showRecoveryActions
          />
        </div>
      </main>
    )
  }

  if (query.isPending) {
    return (
      <main
        className="min-h-[70vh] bg-slate-50 px-4 py-10 small:py-16"
        dir="rtl"
      >
        <div className="mx-auto max-w-2xl rounded-[2rem] bg-white p-8 text-center shadow-xl shadow-slate-200/70 ring-1 ring-slate-100">
          <div className="mx-auto mb-5 h-16 w-16 animate-pulse rounded-full bg-slate-100" />
          <p className="text-base font-black text-slate-700">
            {t("paymentResult.loading")}
          </p>
        </div>
      </main>
    )
  }

  const status = query.isError ? "unknown" : normalizeStatus(query.data?.status)
  const title = t(`paymentResult.${status}Title`)
  const description = query.isError
    ? t("paymentResult.apiError")
    : query.data?.message || t(`paymentResult.${status}Description`)

  return (
    <main className="min-h-[70vh] bg-slate-50 px-4 py-10 small:py-16" dir="rtl">
      <div className="mx-auto max-w-2xl">
        <PaymentResultCard
          status={status}
          title={title}
          description={description}
          detailsTitle={t("paymentResult.paymentDetails")}
          labels={labels}
          result={query.data}
          onRetry={() => query.refetch()}
        />
      </div>
    </main>
  )
}
