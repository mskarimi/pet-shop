"use client"

import { Minus, Plus } from "@medusajs/icons"
import type { HttpTypes } from "@medusajs/types"

import { Button } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { getCartLineItemImage } from "@lib/cart/line-item-image"
import LineItemOptions from "@modules/common/components/line-item-options"
import LineItemPrice from "@modules/common/components/line-item-price"
import LineItemUnitPrice from "@modules/common/components/line-item-unit-price"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import Thumbnail from "@views/product/components/thumbnail"

type CheckoutPreviewItemProps = {
  item: HttpTypes.StoreCartLineItem
  currencyCode: string
  quantity: number
  isUpdatingLine: boolean
  isDeletingLine: boolean
  onQuantityChange: (lineId: string, quantity: number) => void
  onDeleteLine: (lineId: string) => void
}

export function CheckoutPreviewItem({
  item,
  currencyCode,
  quantity,
  isUpdatingLine,
  isDeletingLine,
  onQuantityChange,
  onDeleteLine,
}: CheckoutPreviewItemProps) {
  const { t } = useTranslate("common")

  return (
    <article className="grid gap-4 rounded-3xl border border-slate-100 bg-slate-50 p-3 md:grid-cols-[96px_1fr]">
      <LocalizedClientLink
        href={`/products/${item.product_handle}`}
        className="block overflow-hidden rounded-2xl bg-white"
      >
        <Thumbnail
          thumbnail={getCartLineItemImage(item)}
          size="square"
          className="!rounded-2xl"
        />
      </LocalizedClientLink>

      <div className="min-w-0 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <LocalizedClientLink href={`/products/${item.product_handle}`}>
              <h3 className="line-clamp-2 font-black text-slate-950 hover:text-emerald-700">
                {item.product_title}
              </h3>
            </LocalizedClientLink>
            <LineItemOptions
              variant={item.variant}
              data-testid="product-variant"
            />
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-3 rounded-2xl bg-white p-3 text-sm sm:min-w-64">
            <div>
              <p className="mb-1 text-xs font-bold text-slate-400">
                {t("cart.unitPrice")}
              </p>
              <LineItemUnitPrice
                item={item}
                style="tight"
                currencyCode={currencyCode}
              />
            </div>

            <div className="text-right">
              <p className="mb-1 text-xs font-bold text-slate-400">
                {t("cart.lineTotal")}
              </p>
              <LineItemPrice
                item={item}
                style="tight"
                currencyCode={currencyCode}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="size-10 rounded-full px-0 py-0"
            onClick={() => onQuantityChange(item.id, quantity - 1)}
            disabled={quantity <= 1 || isUpdatingLine}
            aria-label={t("cart.decreaseQuantity")}
          >
            <Minus className="size-4" />
          </Button>
          <span
            className="min-w-10 text-center font-black"
            aria-label={t("cart.quantity")}
          >
            {quantity}
          </span>
          <Button
            type="button"
            variant="outline"
            className="size-10 rounded-full px-0 py-0"
            onClick={() => onQuantityChange(item.id, quantity + 1)}
            disabled={isUpdatingLine}
            aria-label={t("cart.increaseQuantity")}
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
  )
}
