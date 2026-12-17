"use client"

import type { ReactNode } from "react"
import type { HttpTypes } from "@medusajs/types"

import { Button } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { CheckoutPreviewItem } from "./checkout-preview-item"

type QuoteNotice = {
  title: string
  message: string
  tone: "warning" | "info"
}

type CheckoutReviewStepProps = {
  items: HttpTypes.StoreCartLineItem[]
  currencyCode: string
  itemQuantities: Record<string, number>
  canPay: boolean
  paymentError: string | null
  refreshError: string | null
  isRefreshingQuote: boolean
  hasPendingEdits: boolean
  hasSelectableMethod?: boolean
  quoteChangeNotice: QuoteNotice | null
  paymentMethodSelector: ReactNode
  isPlacingOrder: boolean
  placingOrderText: string
  isUpdatingLine: boolean
  removingLineId: string | null
  onBack: () => void
  onRetryRefresh: () => void
  onQuantityChange: (lineId: string, quantity: number) => void
  onDeleteLine: (lineId: string) => void
  onPayment: () => void
}

export function CheckoutReviewStep({
  items,
  currencyCode,
  itemQuantities,
  canPay,
  paymentError,
  refreshError,
  isRefreshingQuote,
  hasPendingEdits,
  hasSelectableMethod = true,
  quoteChangeNotice,
  paymentMethodSelector,
  isPlacingOrder,
  placingOrderText,
  isUpdatingLine,
  removingLineId,
  onBack,
  onRetryRefresh,
  onQuantityChange,
  onDeleteLine,
  onPayment,
}: CheckoutReviewStepProps) {
  const { t } = useTranslate("common")

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-2xl font-black text-slate-950">
            {t("checkout.reviewStep.title")}
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {t("checkout.reviewStep.description")}
          </p>
        </div>
        <Button variant="outline" onClick={onBack} disabled={removingLineId !== null}>
          {t("checkout.reviewStep.changeAddress")}
        </Button>
      </div>

      <div className="space-y-3">
        {items.map((item) => (
          <CheckoutPreviewItem
            key={item.id}
            item={item}
            currencyCode={currencyCode}
            quantity={itemQuantities[item.id] ?? item.quantity}
            isUpdatingLine={isUpdatingLine || removingLineId === item.id}
            isDeletingLine={removingLineId !== null}
            onQuantityChange={onQuantityChange}
            onDeleteLine={onDeleteLine}
          />
        ))}
      </div>

      {paymentMethodSelector}

      {isRefreshingQuote ? (
        <p
          role="status"
          className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm font-semibold leading-6 text-slate-700"
        >
          {t("checkout.reviewStep.refreshingQuote")}
        </p>
      ) : null}
      {!isRefreshingQuote && refreshError ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold leading-6 text-rose-700 sm:flex-row sm:items-center sm:justify-between"
        >
          <p>{refreshError}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetryRefresh}
            disabled={removingLineId !== null}
          >
            {t("checkout.reviewStep.retryRefresh")}
          </Button>
        </div>
      ) : null}
      {quoteChangeNotice ? (
        <div
          role="alert"
          className={
            quoteChangeNotice.tone === "warning"
              ? "space-y-1 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-start text-sm leading-6 text-amber-900"
              : "space-y-1 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-start text-sm leading-6 text-emerald-900"
          }
        >
          <p className="font-black">{quoteChangeNotice.title}</p>
          <p className="font-semibold">{quoteChangeNotice.message}</p>
        </div>
      ) : null}
      {!canPay && !isPlacingOrder && !isRefreshingQuote && !refreshError ? (
        <p className="rounded-2xl bg-amber-50 p-4 text-sm font-semibold leading-6 text-amber-700">
          {hasPendingEdits
            ? t("checkout.reviewStep.pendingUpdateDisabled")
            : !hasSelectableMethod
              ? t("checkout.reviewStep.noEligiblePaymentMethod")
              : t("checkout.reviewStep.paymentTodo")}
        </p>
      ) : null}
      {paymentError ? (
        <p
          role="alert"
          className="rounded-2xl bg-rose-50 p-3 text-sm font-semibold text-rose-600"
        >
          {paymentError}
        </p>
      ) : null}
      <div className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 bg-white/95 p-4 shadow-[0_-12px_30px_rgba(15,23,42,0.08)] backdrop-blur md:static md:bg-transparent md:p-0 md:shadow-none md:backdrop-blur-none">
        <Button
          size="lg"
          className="w-full rounded-2xl bg-emerald-700 hover:bg-emerald-800"
          disabled={!canPay || isPlacingOrder || isUpdatingLine || isRefreshingQuote}
          isLoading={isPlacingOrder}
          onClick={onPayment}
          loadingContent={placingOrderText}
        >
          {t("checkout.reviewStep.paymentButton")}
        </Button>
      </div>
    </div>
  )
}
