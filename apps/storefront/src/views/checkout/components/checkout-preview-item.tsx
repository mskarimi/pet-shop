"use client"

import { Minus, Plus } from "@medusajs/icons"
import type { HttpTypes } from "@medusajs/types"

import { Button } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { getCartLineItemImage } from "@lib/cart/line-item-image"
import { convertToLocale } from "@lib/util/money"
import LineItemOptions from "@modules/common/components/line-item-options"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { clx } from "@modules/common/components/ui"
import Thumbnail from "@components/ui/product-thumbnail"
import { getCheckoutLineItemPreTaxPrices } from "../utils/line-item-pricing"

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
  const preTaxPrices = getCheckoutLineItemPreTaxPrices(item)
  const { hasReducedPrice } = preTaxPrices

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
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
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

          <dl
            className={clx(
              "grid w-full min-w-0 grid-cols-2 gap-x-4 gap-y-1 rounded-2xl bg-white p-3 text-sm sm:w-auto sm:min-w-64 sm:shrink-0",
              hasReducedPrice
                ? "grid-rows-[auto_auto_auto]"
                : "grid-rows-[auto_auto]",
            )}
          >
            <div
              className={clx(
                "grid min-w-0 grid-rows-subgrid items-baseline text-start",
                hasReducedPrice ? "row-span-3" : "row-span-2",
              )}
            >
              <dt className="text-xs font-bold text-slate-400">
                {t("cart.unitPrice")}
              </dt>
              {hasReducedPrice ? (
                <dd className="min-w-0">
                  <span
                    className="text-xs leading-5 text-ui-fg-muted line-through tabular-nums"
                    data-testid="product-unit-original-price"
                  >
                    {convertToLocale({
                      amount: preTaxPrices.originalUnitPrice,
                      currency_code: currencyCode,
                    })}
                  </span>
                </dd>
              ) : null}
              <dd className="min-w-0">
                <span
                  className={clx("text-base-regular tabular-nums", {
                    "text-ui-fg-interactive": hasReducedPrice,
                    "text-ui-fg-muted": !hasReducedPrice,
                  })}
                  data-testid="product-unit-price"
                >
                  {convertToLocale({
                    amount: preTaxPrices.currentUnitPrice,
                    currency_code: currencyCode,
                  })}
                </span>
              </dd>
            </div>

            <div
              className={clx(
                "grid min-w-0 grid-rows-subgrid items-baseline text-end",
                hasReducedPrice ? "row-span-3" : "row-span-2",
              )}
            >
              <dt className="text-xs font-bold text-slate-400">
                {t("cart.lineTotal")}
              </dt>
              {hasReducedPrice ? (
                <dd className="min-w-0">
                  <span
                    className="text-xs leading-5 text-ui-fg-muted line-through tabular-nums"
                    data-testid="product-original-price"
                  >
                    {convertToLocale({
                      amount: preTaxPrices.originalLineTotal,
                      currency_code: currencyCode,
                    })}
                  </span>
                </dd>
              ) : null}
              <dd className="min-w-0">
                <span
                  className={clx("text-base-regular tabular-nums", {
                    "text-ui-fg-interactive": hasReducedPrice,
                    "text-ui-fg-subtle": !hasReducedPrice,
                  })}
                  data-testid="product-price"
                >
                  {convertToLocale({
                    amount: preTaxPrices.currentLineTotal,
                    currency_code: currencyCode,
                  })}
                </span>
              </dd>
            </div>
          </dl>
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
