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
