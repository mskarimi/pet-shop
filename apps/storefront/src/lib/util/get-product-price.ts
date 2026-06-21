import { HttpTypes } from "@medusajs/types"
import { getPercentageDiff } from "./get-percentage-diff"
import { convertToLocale } from "./money"

export type VariantWithPrice = HttpTypes.StoreProductVariant & {
  calculated_price?: {
    calculated_amount: number
    original_amount: number
    currency_code: string
    calculated_price: {
      price_list_type: string
    }
  }
}

export const getPricesForVariant = (variant?: VariantWithPrice) => {
  const calculatedAmount = variant?.calculated_price?.calculated_amount
  const originalAmount = variant?.calculated_price?.original_amount
  const currencyCode = variant?.calculated_price?.currency_code

  if (
    !Number.isFinite(calculatedAmount) ||
    !Number.isFinite(originalAmount) ||
    !currencyCode ||
    calculatedAmount == null ||
    calculatedAmount <= 0 ||
    originalAmount == null ||
    originalAmount <= 0
  ) {
    return null
  }

  return {
    calculated_price_number: calculatedAmount,
    calculated_price: convertToLocale({
      amount: calculatedAmount,
      currency_code: currencyCode,
    }),
    original_price_number: originalAmount,
    original_price: convertToLocale({
      amount: originalAmount,
      currency_code: currencyCode,
    }),
    currency_code: currencyCode,
    price_type: variant.calculated_price.calculated_price.price_list_type,
    percentage_diff: getPercentageDiff(originalAmount, calculatedAmount),
  }
}

export function getVariantStockStatus(variant?: HttpTypes.StoreProductVariant): {
  inStock: boolean
  maxQuantity: number
} {
  if (!variant) {
    return { inStock: false, maxQuantity: 0 }
  }

  if (!variant.manage_inventory || variant.allow_backorder) {
    return { inStock: true, maxQuantity: 99 }
  }

  const inventoryQuantity = variant.inventory_quantity ?? 0

  return {
    inStock: inventoryQuantity > 0,
    maxQuantity: inventoryQuantity > 0 ? inventoryQuantity : 99,
  }
}

export function isVariantPurchasable(variant?: VariantWithPrice) {
  return Boolean(
    variant?.id &&
      getVariantStockStatus(variant).inStock &&
      getPricesForVariant(variant),
  )
}

export function getLowestAvailableVariant(product: HttpTypes.StoreProduct) {
  const variants = (product.variants ?? []) as VariantWithPrice[]

  return variants
    .map((variant) => ({ variant, price: getPricesForVariant(variant) }))
    .filter(({ variant, price }) =>
      Boolean(variant.id && price && getVariantStockStatus(variant).inStock),
    )
    .sort((a, b) => {
      return (
        (a.price?.calculated_price_number ?? Number.POSITIVE_INFINITY) -
        (b.price?.calculated_price_number ?? Number.POSITIVE_INFINITY)
      )
    })[0] ?? null
}

export function getProductPrice({
  product,
  variantId,
}: {
  product: HttpTypes.StoreProduct
  variantId?: string
}) {
  if (!product || !product.id) {
    throw new Error("No product provided")
  }

  const cheapestPrice = () => {
    if (!product || !product.variants?.length) {
      return null
    }

    const cheapestVariant = (product.variants as VariantWithPrice[])
      .filter((v) => !!getPricesForVariant(v))
      .sort((a, b) => {
        return (
          (a.calculated_price?.calculated_amount ?? 0) -
          (b.calculated_price?.calculated_amount ?? 0)
        )
      })[0]

    return getPricesForVariant(cheapestVariant)
  }

  const variantPrice = () => {
    if (!product || !variantId) {
      return null
    }

    const variant = product.variants?.find(
      (v) => v.id === variantId || v.sku === variantId,
    ) as VariantWithPrice | undefined

    if (!variant) {
      return null
    }

    return getPricesForVariant(variant)
  }

  return {
    product,
    cheapestPrice: cheapestPrice(),
    variantPrice: variantPrice(),
  }
}
