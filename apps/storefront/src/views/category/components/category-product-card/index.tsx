"use client"

import { addToCart } from "@lib/data/cart"
import { getProductPrice } from "@lib/util/get-product-price"
import { HttpTypes } from "@medusajs/types"
import { Button, clx } from "@modules/common/components/ui"
import PlaceholderImage from "@modules/common/icons/placeholder-image"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import Image from "next/image"
import { useMemo, useState } from "react"

type CategoryProductCardProps = {
  product: HttpTypes.StoreProduct
}

const getMetadataString = (
  metadata: HttpTypes.StoreProduct["metadata"],
  keys: string[],
) => {
  if (!metadata) {
    return undefined
  }

  for (const key of keys) {
    const value = metadata[key]

    if (typeof value === "string" || typeof value === "number") {
      return String(value)
    }
  }
}

const getMetadataNumber = (
  metadata: HttpTypes.StoreProduct["metadata"],
  keys: string[],
) => {
  const value = getMetadataString(metadata, keys)
  const numberValue = value ? Number(value) : Number.NaN

  return Number.isFinite(numberValue) ? numberValue : undefined
}

const getBadges = (product: HttpTypes.StoreProduct, hasSalePrice: boolean) => {
  const metadataBadge = getMetadataString(product.metadata, [
    "badge",
    "label",
    "tagline",
  ])
  const tagBadges = product.tags?.map((tag) => tag.value).filter(Boolean) ?? []

  return [hasSalePrice ? "تخفیف" : undefined, metadataBadge, ...tagBadges]
    .filter(Boolean)
    .slice(0, 3) as string[]
}

const getDefaultVariant = (product: HttpTypes.StoreProduct) => {
  if (!product.variants?.length) {
    return undefined
  }

  return (
    product.variants.find((variant) => {
      if (!variant.manage_inventory || variant.allow_backorder) {
        return true
      }

      return (variant.inventory_quantity ?? 0) > 0
    }) ?? product.variants[0]
  )
}

export default function CategoryProductCard({
  product,
}: CategoryProductCardProps) {
  const [isAdding, setIsAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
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
      ? `${cheapestPrice.percentage_diff}٪ تخفیف`
      : undefined

  const handleAddToCart = async () => {
    if (!defaultVariant?.id) {
      setAddError("این محصول تنوع قابل خرید ندارد")
      return
    }

    setIsAdding(true)
    setAddError(null)

    try {
      await addToCart({ variantId: defaultVariant.id, quantity: 1 })
    } catch {
      setAddError("افزودن به سبد خرید ناموفق بود")
    } finally {
      setIsAdding(false)
    }
  }

  return (
    <article className="group flex h-full flex-col rounded-large border border-ui-border-base bg-white p-3 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-ui-border-strong hover:shadow-elevation-card-hover">
      <LocalizedClientLink
        href={`/products/${product.handle}`}
        className="flex flex-1 flex-col"
        aria-label={product.title}
      >
        <div className="relative aspect-square overflow-hidden rounded-large bg-ui-bg-subtle">
          {image ? (
            <Image
              src={image}
              alt={product.title ?? "Product image"}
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
              <span className="text-sm text-ui-fg-muted">قیمت ناموجود</span>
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
        افزودن به سبد خرید
      </Button>
      {addError && (
        <p className="mt-2 text-center text-xs text-rose-600">{addError}</p>
      )}
    </article>
  )
}
