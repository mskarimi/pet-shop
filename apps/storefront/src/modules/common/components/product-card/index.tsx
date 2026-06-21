"use client"

import "@lib/i18n/react"

import { Button } from "@components/ui"
import { cn } from "@lib/utils"
import {
  getLowestAvailableVariant,
  getVariantStockStatus,
} from "@lib/util/get-product-price"
import type { HttpTypes } from "@medusajs/types"
import PlaceholderImage from "@modules/common/icons/placeholder-image"
import {
  useAddToCartMutation,
  useCurrentCartQuery,
  useDeleteCartLineItemMutation,
  useUpdateCartLineItemMutation,
} from "@queries/cart"
import { Minus, Plus } from "@medusajs/icons"
import Image from "next/image"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import LocalizedClientLink from "../localized-client-link"

const QUANTITY_UPDATE_DEBOUNCE_MS = 750

export type ProductCardProps = {
  product: HttpTypes.StoreProduct
}

function getMetadataString(
  metadata: HttpTypes.StoreProduct["metadata"],
  keys: string[],
) {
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

function getMetadataNumber(
  metadata: HttpTypes.StoreProduct["metadata"],
  keys: string[],
) {
  const value = getMetadataString(metadata, keys)
  const numberValue = value ? Number(value) : Number.NaN

  return Number.isFinite(numberValue) ? numberValue : undefined
}

function getBadges(product: HttpTypes.StoreProduct, hasSalePrice: boolean) {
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

type QuantityCounterProps = {
  value: number
  max: number
  disabled?: boolean
  onIncrement: () => void
  onDecrement: () => void
  labels: {
    quantity: string
    increase: string
    decrease: string
  }
}

function QuantityCounter({
  value,
  max,
  disabled,
  onIncrement,
  onDecrement,
  labels,
}: QuantityCounterProps) {
  return (
    <div
      className="h-8 mt-2 flex w-full items-center justify-between rounded-full border border-slate-200 bg-white p-1"
      aria-label={labels.quantity}
    >
      <button
        type="button"
        className="flex size-6 items-center justify-center rounded-full bg-slate-100 text-base font-bold text-slate-700 transition hover:bg-slate-200 disabled:pointer-events-none disabled:opacity-40"
        disabled={disabled || value >= max}
        onClick={onIncrement}
        aria-label={labels.increase}
      >
        <Plus className="size-3" />
      </button>
      <span
        className="min-w-10 text-center text-sm font-bold text-slate-950"
        aria-live="polite"
      >
        {value}
      </span>
      <button
        type="button"
        className="flex size-6 items-center justify-center rounded-full bg-slate-100 text-base font-bold text-slate-700 transition hover:bg-slate-200 disabled:pointer-events-none disabled:opacity-40"
        disabled={disabled}
        onClick={onDecrement}
        aria-label={labels.decrease}
      >
        <Minus className="size-3" />
      </button>
    </div>
  )
}

export default function ProductCard({ product }: ProductCardProps) {
  const { t } = useTranslation()
  const { data: cart } = useCurrentCartQuery()
  const addToCartMutation = useAddToCartMutation()
  const updateLineItemMutation = useUpdateCartLineItemMutation()
  const deleteLineItemMutation = useDeleteCartLineItemMutation()
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const updateAbortControllerRef = useRef<AbortController | null>(null)

  const image = product.thumbnail || product.images?.[0]?.url
  const lowestAvailableVariant = useMemo(
    () => getLowestAvailableVariant(product),
    [product],
  )
  const selectedVariant = lowestAvailableVariant?.variant
  const selectedPrice = lowestAvailableVariant?.price ?? null
  const { inStock, maxQuantity } = useMemo(
    () => getVariantStockStatus(selectedVariant),
    [selectedVariant],
  )
  const cartItem = useMemo(() => {
    if (!selectedVariant?.id) {
      return undefined
    }

    return cart?.items?.find((item) => {
      return (
        item.variant_id === selectedVariant.id ||
        item.variant?.id === selectedVariant.id
      )
    })
  }, [cart?.items, selectedVariant?.id])
  const cartQuantity = cartItem?.quantity ?? 0
  const [optimisticQuantity, setOptimisticQuantity] = useState(cartQuantity)
  const rating = getMetadataNumber(product.metadata, [
    "rating",
    "average_rating",
  ])
  const reviewCount = getMetadataNumber(product.metadata, [
    "reviews",
    "review_count",
    "reviews_count",
  ])
  const badges = getBadges(product, selectedPrice?.price_type === "sale")
  const discountText =
    selectedPrice?.price_type === "sale" &&
    selectedPrice.percentage_diff !== "0"
      ? t("category.productCard.discount", {
          percentage: selectedPrice.percentage_diff,
        })
      : undefined
  const isMutatingCart =
    addToCartMutation.isPending || deleteLineItemMutation.isPending

  useEffect(() => {
    setOptimisticQuantity(cartQuantity)
  }, [cartQuantity])

  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current)
      }

      updateAbortControllerRef.current?.abort()
    }
  }, [])

  const handleAddToCart = () => {
    if (!selectedVariant?.id) {
      toast.error(t("category.productCard.errors.variantUnavailable"))
      return
    }

    if (!selectedPrice || !inStock) {
      toast.error(t("product.outOfStock"))
      return
    }

    addToCartMutation.mutate(
      { variantId: selectedVariant.id, quantity: 1 },
      {
        onSuccess: () => {
          setOptimisticQuantity(1)
          toast.success(t("category.productCard.addedToCart"))
        },
        onError: () => {
          toast.error(t("category.productCard.errors.addFailed"))
        },
      },
    )
  }

  const cancelPendingQuantityUpdate = () => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current)
      debounceRef.current = null
    }

    updateAbortControllerRef.current?.abort()
    updateAbortControllerRef.current = null
  }

  const scheduleQuantityUpdate = (nextQuantity: number) => {
    if (!cart?.id || !cartItem?.id) {
      return
    }

    cancelPendingQuantityUpdate()

    setOptimisticQuantity(nextQuantity)

    if (nextQuantity <= 0) {
      deleteLineItemMutation.mutate(cartItem.id, {
        onSuccess: () => {
          setOptimisticQuantity(0)
          toast.success(t("category.productCard.removedFromCart"))
        },
        onError: () => {
          setOptimisticQuantity(cartQuantity)
          toast.error(t("category.productCard.errors.updateFailed"))
        },
      })
      return
    }

    const abortController = new AbortController()
    updateAbortControllerRef.current = abortController

    debounceRef.current = setTimeout(() => {
      debounceRef.current = null

      updateLineItemMutation.mutate(
        {
          cartId: cart.id,
          lineId: cartItem.id,
          quantity: nextQuantity,
          signal: abortController.signal,
        },
        {
          onError: () => {
            if (abortController.signal.aborted) {
              return
            }

            setOptimisticQuantity(cartQuantity)
            toast.error(t("category.productCard.errors.updateFailed"))
          },
          onSettled: () => {
            if (updateAbortControllerRef.current === abortController) {
              updateAbortControllerRef.current = null
            }
          },
        },
      )
    }, QUANTITY_UPDATE_DEBOUNCE_MS)
  }

  const handleIncrement = () => {
    scheduleQuantityUpdate(Math.min(maxQuantity, optimisticQuantity + 1))
  }

  const handleDecrement = () => {
    scheduleQuantityUpdate(optimisticQuantity <= 1 ? 0 : optimisticQuantity - 1)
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
              alt={product.title ?? t("category.productCard.productImageAlt")}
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
            {selectedPrice ? (
              <div className="flex flex-wrap items-baseline justify-end gap-x-2 gap-y-1">
                {selectedPrice.price_type === "sale" && (
                  <span className="text-xs text-ui-fg-muted line-through">
                    {selectedPrice.original_price}
                  </span>
                )}
                <span
                  className={cn("text-lg font-bold", {
                    "text-emerald-700": selectedPrice.price_type === "sale",
                    "text-ui-fg-base": selectedPrice.price_type !== "sale",
                  })}
                >
                  {selectedPrice.calculated_price}
                </span>
              </div>
            ) : (
              <span className="text-sm text-ui-fg-muted">
                {t("product.outOfStock")}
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

      {cartItem ? (
        <QuantityCounter
          value={Math.max(1, optimisticQuantity)}
          max={maxQuantity}
          disabled={isMutatingCart}
          onIncrement={handleIncrement}
          onDecrement={handleDecrement}
          labels={{
            quantity: t("cart.quantity"),
            increase: t("category.productCard.increaseQuantity"),
            decrease:
              optimisticQuantity <= 1
                ? t("cart.remove")
                : t("category.productCard.decreaseQuantity"),
          }}
        />
      ) : (
        <Button
          type="button"
          size="sm"
          variant="primary"
          className="mt-2 h-7 w-full"
          disabled={
            !selectedVariant?.id ||
            !selectedPrice ||
            !inStock ||
            addToCartMutation.isPending
          }
          isLoading={addToCartMutation.isPending}
          onClick={handleAddToCart}
          loadingContent={t("common.loading")}
        >
          {selectedPrice && inStock
            ? t("cart.addToCart")
            : t("product.outOfStock")}
        </Button>
      )}
    </article>
  )
}
