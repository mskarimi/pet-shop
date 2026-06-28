"use client"

import { Minus, Plus } from "@medusajs/icons"
import type { ReactNode } from "react"
import type { HttpTypes } from "@medusajs/types"

import { Button } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { convertToLocale } from "@lib/util/money"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import Thumbnail from "@views/product/components/thumbnail"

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
    <div className="space-y-5 pb-[calc(10rem+env(safe-area-inset-bottom))] md:pb-0">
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
          <article
            key={item.id}
            className="grid gap-4 rounded-3xl border border-slate-100 bg-slate-50 p-3 md:grid-cols-[96px_1fr]"
          >
            <LocalizedClientLink
              href={`/products/${item.product_handle}`}
              className="block overflow-hidden rounded-2xl bg-white"
            >
              <Thumbnail
                thumbnail={item.thumbnail}
                images={item.variant?.product?.images}
                size="square"
                className="!rounded-2xl"
              />
            </LocalizedClientLink>
            <div className="min-w-0 space-y-3">
              <h3 className="line-clamp-2 font-black text-slate-950">
                {item.product_title}
              </h3>
              <p className="text-sm font-bold text-slate-700">
                {convertToLocale({
                  amount: item.total ?? 0,
                  currency_code: currencyCode,
                })}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="size-10 rounded-full px-0 py-0"
                  onClick={() =>
                    onQuantityChange(item.id, itemQuantities[item.id] - 1)
                  }
                  disabled={itemQuantities[item.id] <= 1 || isUpdatingLine}
                >
                  <Minus className="size-4" />
                </Button>
                <span className="min-w-10 text-center font-black">
                  {itemQuantities[item.id]}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  className="size-10 rounded-full px-0 py-0"
                  onClick={() =>
                    onQuantityChange(item.id, itemQuantities[item.id] + 1)
                  }
                  disabled={isUpdatingLine}
                >
                  <Plus className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  onClick={() => onDeleteLine(item.id)}
                  disabled={isDeletingLine}
                >
                  {t("cart.remove")}
                </Button>
              </div>
            </div>
          </article>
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
