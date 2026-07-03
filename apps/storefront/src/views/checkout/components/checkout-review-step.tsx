"use client"

import type { ReactNode } from "react"
import type { HttpTypes } from "@medusajs/types"

import { Button } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { CheckoutPreviewItem } from "./checkout-preview-item"

type CheckoutReviewStepProps = {
  items: HttpTypes.StoreCartLineItem[]
  currencyCode: string
  itemQuantities: Record<string, number>
  canPay: boolean
  paymentError: string | null
  paymentMethodSelector: ReactNode
  isPlacingOrder: boolean
  placingOrderText: string
  isUpdatingLine: boolean
  isDeletingLine: boolean
  onBack: () => void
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
  paymentMethodSelector,
  isPlacingOrder,
  placingOrderText,
  isUpdatingLine,
  isDeletingLine,
  onBack,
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
        <Button variant="outline" onClick={onBack}>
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
            isUpdatingLine={isUpdatingLine}
            isDeletingLine={isDeletingLine}
            onQuantityChange={onQuantityChange}
            onDeleteLine={onDeleteLine}
          />
        ))}
      </div>

      {paymentMethodSelector}

      {!canPay ? (
        <p className="rounded-2xl bg-amber-50 p-4 text-sm font-semibold leading-6 text-amber-700">
          {t("checkout.reviewStep.paymentTodo")}
        </p>
      ) : null}
      {paymentError ? (
        <p className="rounded-2xl bg-rose-50 p-3 text-sm font-semibold text-rose-600">
          {paymentError}
        </p>
      ) : null}
      <div className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 bg-white/95 p-4 shadow-[0_-12px_30px_rgba(15,23,42,0.08)] backdrop-blur md:static md:bg-transparent md:p-0 md:shadow-none md:backdrop-blur-none">
        <Button
          size="lg"
          className="w-full rounded-2xl bg-emerald-700 hover:bg-emerald-800"
          disabled={!canPay || isPlacingOrder || isUpdatingLine}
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
