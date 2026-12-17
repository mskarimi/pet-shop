export const PRICE_ORDER_MODES = {
  asc: "price_asc",
  desc: "price_desc",
} as const

export type PriceOrderMode =
  (typeof PRICE_ORDER_MODES)[keyof typeof PRICE_ORDER_MODES]

export type RankingVariant = {
  id?: string | null
  manage_inventory?: boolean | null
  allow_backorder?: boolean | null
  inventory_quantity?: number | null
  calculated_price?: {
    calculated_amount?: number | null
    original_amount?: number | null
    currency_code?: string | null
  } | null
}

export type PriceRankableProduct = {
  id: string
  variants?: RankingVariant[] | null
}

export type ResolvedProductListOrder =
  | {
      mode: "price"
      direction: "asc" | "desc"
    }
  | {
      mode: "graph"
      order: Record<string, "ASC" | "DESC">
    }

export function isPriceOrder(order?: string): order is PriceOrderMode {
  return order === PRICE_ORDER_MODES.asc || order === PRICE_ORDER_MODES.desc
}

export function isVariantPurchasableForRanking(
  variant?: RankingVariant | null,
): boolean {
  if (!variant?.id) {
    return false
  }

  const inStock =
    !variant.manage_inventory ||
    Boolean(variant.allow_backorder) ||
    (variant.inventory_quantity ?? 0) > 0

  if (!inStock) {
    return false
  }

  const calculatedAmount = variant.calculated_price?.calculated_amount
  const originalAmount = variant.calculated_price?.original_amount
  const currencyCode = variant.calculated_price?.currency_code

  return (
    typeof calculatedAmount === "number" &&
    Number.isFinite(calculatedAmount) &&
    calculatedAmount > 0 &&
    typeof originalAmount === "number" &&
    Number.isFinite(originalAmount) &&
    originalAmount > 0 &&
    typeof currencyCode === "string" &&
    currencyCode.length > 0
  )
}

export function getLowestPurchasableRegionalPrice(
  product: PriceRankableProduct,
): number | null {
  let lowestPrice: number | null = null

  for (const variant of product.variants ?? []) {
    if (!isVariantPurchasableForRanking(variant)) {
      continue
    }

    const amount = variant.calculated_price!.calculated_amount!
    if (lowestPrice === null || amount < lowestPrice) {
      lowestPrice = amount
    }
  }

  return lowestPrice
}

export function compareProductIds(a: string, b: string): number {
  if (a < b) {
    return -1
  }

  if (a > b) {
    return 1
  }

  return 0
}

export function sortProductsByEffectivePrice<T extends PriceRankableProduct>(
  products: readonly T[],
  direction: "asc" | "desc",
): T[] {
  const entries = products.map((product) => ({
    product,
    effectivePrice: getLowestPurchasableRegionalPrice(product),
  }))

  entries.sort((left, right) => {
    const leftPrice = left.effectivePrice
    const rightPrice = right.effectivePrice

    if (leftPrice === null && rightPrice === null) {
      return compareProductIds(left.product.id, right.product.id)
    }

    // Products without a priced purchasable variant always rank after priced products.
    if (leftPrice === null) {
      return 1
    }

    if (rightPrice === null) {
      return -1
    }

    if (leftPrice !== rightPrice) {
      return direction === "asc"
        ? leftPrice - rightPrice
        : rightPrice - leftPrice
    }

    return compareProductIds(left.product.id, right.product.id)
  })

  return entries.map((entry) => entry.product)
}

export function resolveProductListOrder(
  rawOrder?: string,
): ResolvedProductListOrder {
  const trimmed = rawOrder?.trim()

  if (trimmed === PRICE_ORDER_MODES.asc) {
    return { mode: "price", direction: "asc" }
  }

  if (trimmed === PRICE_ORDER_MODES.desc) {
    return { mode: "price", direction: "desc" }
  }

  if (!trimmed || trimmed === "-created_at") {
    return {
      mode: "graph",
      order: { created_at: "DESC", id: "ASC" },
    }
  }

  if (trimmed === "created_at") {
    return {
      mode: "graph",
      order: { created_at: "ASC", id: "ASC" },
    }
  }

  const isDesc = trimmed.startsWith("-")
  const field = isDesc ? trimmed.slice(1) : trimmed

  if (!field) {
    return {
      mode: "graph",
      order: { created_at: "DESC", id: "ASC" },
    }
  }

  if (field === "id") {
    return {
      mode: "graph",
      order: { id: isDesc ? "DESC" : "ASC" },
    }
  }

  return {
    mode: "graph",
    order: {
      [field]: isDesc ? "DESC" : "ASC",
      id: "ASC",
    },
  }
}
