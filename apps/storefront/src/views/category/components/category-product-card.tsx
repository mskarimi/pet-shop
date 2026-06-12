"use client"

import "@lib/i18n/react"

import { addToCart } from "@lib/data/cart"
import { getProductPrice } from "@lib/util/get-product-price"
import { Button, clx } from "@modules/common/components/ui"
import PlaceholderImage from "@modules/common/icons/placeholder-image"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import Image from "next/image"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import type { CategoryProductCardProps } from "../types"
import { getBadges, getDefaultVariant, getMetadataNumber } from "../utils"

export default function CategoryProductCard({
  product,
}: CategoryProductCardProps) {
  const [isAdding, setIsAdding] = useState(false)
  const { t } = useTranslation()
  const image = product.thumbnail || product.images?.[0]?.url
  const { cheapestPrice } = getProductPrice({ product })
  const defaultVariant = useMemo(() => getDefaultVariant(product), [product])
  const rating = getMetadataNumber(product.metadata, [
    "rating",
    "average_rating",
  ])
  const reviewCount = getMetadataNumber(product.metadata, [
    "reviews",
    "review_count",
    "reviews_count",
  ])
  const badges = getBadges(product, cheapestPrice?.price_type === "sale")
  const discountText =
    cheapestPrice?.price_type === "sale" &&
    cheapestPrice.percentage_diff !== "0"
      ? t("category.productCard.discount", {
          percentage: cheapestPrice.percentage_diff,
        })
      : undefined

  const handleAddToCart = async () => {
    if (!defaultVariant?.id) {
      toast.error(t("category.productCard.errors.variantUnavailable"))
      return
    }

    setIsAdding(true)
    try {
      await addToCart({ variantId: defaultVariant.id, quantity: 1 })
      toast.success(t("category.productCard.addedToCart"))
    } catch {
      toast.error(t("category.productCard.errors.addFailed"))
    } finally {
      setIsAdding(false)
    }
  }

  return (
    <article className="group flex h-full flex-col rounded-large border border-ui-border-base bg-white p-3 shadow-sm transition-colors duration-200 hover:border-ui-border-strong">
      <LocalizedClientLink
        href={`/products/${product.handle}`}
        className="flex flex-1 flex-col"
        aria-label={product.title}
      >
        <div className="relative aspect-[3/2] overflow-hidden rounded-large bg-ui-bg-subtle">
          {image ? (
            <Image
              src={image}
              alt={
                product.title ?? t("category.productCard.productImageAlt")
              }
              fill
              sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 240px"
              className="object-contain p-5 transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-ui-fg-muted">
              <PlaceholderImage size={32} />
            </div>
          )}

          {badges.length > 0 && (
            <div className="absolute right-2 top-2 flex max-w-[80%] flex-wrap justify-end gap-1">
              {badges.map((badge) => (
                <span
                  key={badge}
                  className="rounded-full bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white shadow-sm"
                >
                  {badge}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col gap-2 pt-3 text-right">
          <h3 className="line-clamp-2 min-h-[44px] text-sm font-semibold leading-6 text-ui-fg-base transition-colors group-hover:text-emerald-700">
            {product.title}
          </h3>

          {(rating || reviewCount) && (
            <div className="flex items-center justify-end gap-1 text-xs text-ui-fg-muted">
              {reviewCount ? <span>({reviewCount})</span> : null}
              {rating ? <span>{rating.toFixed(1)}</span> : null}
              <span className="text-amber-400" aria-hidden="true">
                ★★★★★
              </span>
            </div>
          )}

          <div className="mt-auto flex flex-col gap-1">
            {cheapestPrice ? (
              <div className="flex flex-wrap items-baseline justify-end gap-x-2 gap-y-1">
                {cheapestPrice.price_type === "sale" && (
                  <span className="text-xs text-ui-fg-muted line-through">
                    {cheapestPrice.original_price}
                  </span>
                )}
                <span
                  className={clx("text-lg font-bold", {
                    "text-emerald-700": cheapestPrice.price_type === "sale",
                    "text-ui-fg-base": cheapestPrice.price_type !== "sale",
                  })}
                >
                  {cheapestPrice.calculated_price}
                </span>
              </div>
            ) : (
              <span className="text-sm text-ui-fg-muted">
                {t("product.priceUnavailable")}
              </span>
            )}

            {discountText && (
              <span className="text-right text-xs font-semibold text-rose-600">
                {discountText}
              </span>
            )}
          </div>
        </div>
      </LocalizedClientLink>

      <Button
        type="button"
        size="small"
        className="mt-2 w-full rounded-full bg-emerald-600 hover:bg-emerald-700"
        disabled={!defaultVariant?.id || isAdding}
        isLoading={isAdding}
        onClick={handleAddToCart}
      >
        {t("cart.addToCart")}
      </Button>
    </article>
  )
}
