import type { HttpTypes } from "@medusajs/types"

export const flattenCategories = (
  categories: HttpTypes.StoreProductCategory[],
) => {
  const result: HttpTypes.StoreProductCategory[] = []

  const visit = (category: HttpTypes.StoreProductCategory) => {
    result.push(category)
    category.category_children?.forEach(visit)
  }

  categories.forEach(visit)

  return result
}

export const getDescendants = (category: HttpTypes.StoreProductCategory) => {
  const descendants: HttpTypes.StoreProductCategory[] = []

  const visit = (child: HttpTypes.StoreProductCategory) => {
    descendants.push(child)
    child.category_children?.forEach(visit)
  }

  category.category_children?.forEach(visit)

  return descendants
}

export const getTopLevelCategories = (
  categories: HttpTypes.StoreProductCategory[],
) => {
  const childIds = new Set<string>()

  categories.forEach((category) => {
    category.category_children?.forEach(
      (child) => child.id && childIds.add(child.id),
    )
  })

  return categories.filter(
    (category) => !category.parent_category_id && !childIds.has(category.id),
  )
}

export const getColumnCount = (width: number) => {
  if (width >= 1000) {
    return 4
  }

  if (width >= 820) {
    return 3
  }

  if (width >= 420) {
    return 2
  }

  return 1
}

export const getRowHeightCount = (width: number) => {
  if (width >= 1000) {
    return 330
  }

  if (width >= 820) {
    return 380
  }

  if (width >= 550) {
    return 430
  }

  if (width >= 420) {
    return 350
  }

  if (width >= 350) {
    return 430
  }
  return 380
}

export const getMetadataString = (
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

export const getMetadataNumber = (
  metadata: HttpTypes.StoreProduct["metadata"],
  keys: string[],
) => {
  const value = getMetadataString(metadata, keys)
  const numberValue = value ? Number(value) : Number.NaN

  return Number.isFinite(numberValue) ? numberValue : undefined
}

export const getBadges = (
  product: HttpTypes.StoreProduct,
  hasSalePrice: boolean,
) => {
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

export const getDefaultVariant = (product: HttpTypes.StoreProduct) => {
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
