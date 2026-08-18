import type { HttpTypes } from "@medusajs/types"

export const flattenCategories = (
  categories: HttpTypes.StoreProductCategory[],
) => {
  const result: HttpTypes.StoreProductCategory[] = []
  const visited = new Set<string>()

  const visit = (category: HttpTypes.StoreProductCategory) => {
    if (visited.has(category.id)) {
      return
    }

    visited.add(category.id)
    result.push(category)
    category.category_children?.forEach(visit)
  }

  categories.forEach(visit)

  return result
}

export const getDescendants = (category: HttpTypes.StoreProductCategory) => {
  const descendants: HttpTypes.StoreProductCategory[] = []
  const visited = new Set<string>([category.id])

  const visit = (child: HttpTypes.StoreProductCategory) => {
    if (visited.has(child.id)) {
      return
    }

    visited.add(child.id)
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

export const getCategoryTree = (
  categories: HttpTypes.StoreProductCategory[],
) => {
  const allCategories = flattenCategories(categories)
  const categoriesById = new Map<string, HttpTypes.StoreProductCategory>()
  const parentIdsByChildId = new Map<string, string>()

  allCategories.forEach((category) => {
    if (!categoriesById.has(category.id)) {
      categoriesById.set(category.id, {
        ...category,
        category_children: [],
      })
    }

    category.category_children?.forEach((child) => {
      parentIdsByChildId.set(child.id, category.id)
    })
  })

  const childIds = new Set<string>()

  const wouldCreateCycle = (categoryId: string, parentId: string) => {
    const visited = new Set<string>()
    let currentParentId: string | undefined = parentId

    while (currentParentId && !visited.has(currentParentId)) {
      if (currentParentId === categoryId) {
        return true
      }

      visited.add(currentParentId)
      const currentCategory = categoriesById.get(currentParentId)
      currentParentId =
        currentCategory?.parent_category_id ??
        parentIdsByChildId.get(currentParentId)
    }

    return false
  }

  allCategories.forEach((category) => {
    const treeCategory = categoriesById.get(category.id)
    const parentId =
      category.parent_category_id ?? parentIdsByChildId.get(category.id)
    const parent = parentId ? categoriesById.get(parentId) : undefined

    if (
      !treeCategory ||
      !parent ||
      childIds.has(category.id) ||
      wouldCreateCycle(category.id, parent.id)
    ) {
      return
    }

    parent.category_children?.push(treeCategory)
    childIds.add(category.id)
  })

  return Array.from(categoriesById.values()).filter(
    (category) => !childIds.has(category.id),
  )
}

export const getCategoryHref = ({
  rootHandle,
  categoryHandle,
  searchParams,
}: {
  rootHandle: string
  categoryHandle?: string
  searchParams?: URLSearchParams
}) => {
  const params = new URLSearchParams(searchParams?.toString())

  if (categoryHandle && categoryHandle !== rootHandle) {
    params.set("category", categoryHandle)
  } else {
    params.delete("category")
  }

  params.delete("page")

  return `/categories/${rootHandle}${
    params.toString() ? `?${params.toString()}` : ""
  }`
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
    return 360
  }

  if (width >= 820) {
    return 380
  }

  if (width >= 780) {
    return 450
  }

  if (width >= 620) {
    return 430
  }

  if (width >= 550) {
    return 380
  }

  if (width >= 420) {
    return 350
  }

  if (width >= 380) {
    return 460
  }

  if (width >= 350) {
    return 430
  }

  if (width >= 300) {
    return 410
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
