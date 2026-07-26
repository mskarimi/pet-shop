import type { BreadcrumbItem } from "@components/ui/breadcrumb"
import type { HttpTypes } from "@medusajs/types"

type CategoryPathNode = Pick<
  HttpTypes.StoreProductCategory,
  | "id"
  | "name"
  | "handle"
  | "parent_category_id"
  | "parent_category"
  | "category_children"
>

const addCategoryToIndex = (
  category: CategoryPathNode,
  categoriesById: Map<string, CategoryPathNode>,
  visited: Set<string>,
) => {
  if (!category.id || visited.has(category.id)) {
    return
  }

  visited.add(category.id)
  if (!categoriesById.has(category.id)) {
    categoriesById.set(category.id, category)
  }

  if (category.parent_category) {
    addCategoryToIndex(category.parent_category, categoriesById, visited)
  }

  for (const child of category.category_children ?? []) {
    addCategoryToIndex(child, categoriesById, visited)
  }
}

export const createCategoryIndex = (
  categories: HttpTypes.StoreProductCategory[],
  category?: HttpTypes.StoreProductCategory,
) => {
  const categoriesById = new Map<string, CategoryPathNode>()

  for (const item of category ? [...categories, category] : categories) {
    addCategoryToIndex(item, categoriesById, new Set<string>())
  }

  return categoriesById
}

export const getCategoryPath = ({
  category,
  categories,
}: {
  category: HttpTypes.StoreProductCategory
  categories: HttpTypes.StoreProductCategory[]
}) => {
  const categoriesById = createCategoryIndex(categories, category)
  const path: CategoryPathNode[] = []
  const visited = new Set<string>()
  let current: CategoryPathNode | undefined = category

  while (current?.id && !visited.has(current.id)) {
    visited.add(current.id)
    path.push(current)

    const parentId: string | null | undefined =
      current.parent_category_id ?? current.parent_category?.id
    current = parentId ? categoriesById.get(parentId) : undefined
  }

  return path.reverse()
}

export const categoryPathToBreadcrumbItems = ({
  path,
  hrefForCategory,
  current = false,
}: {
  path: CategoryPathNode[]
  hrefForCategory: (category: CategoryPathNode) => string | undefined
  current?: boolean
}): BreadcrumbItem[] => {
  const namedPath = path.filter((category) => Boolean(category.name))

  return namedPath.map((category, index) => {
    const isCurrent = current && index === namedPath.length - 1

    return {
      label: category.name,
      href: isCurrent ? undefined : hrefForCategory(category),
      current: isCurrent,
    }
  })
}

export const selectProductCategoryPath = ({
  productCategories,
  categories,
}: {
  productCategories: HttpTypes.StoreProductCategory[] | null | undefined
  categories: HttpTypes.StoreProductCategory[]
}) => {
  const categoriesById = createCategoryIndex(categories)
  const pathsByKey = new Map<string, CategoryPathNode[]>()

  for (const productCategory of productCategories ?? []) {
    const category = productCategory.id
      ? categoriesById.get(productCategory.id)
      : undefined

    if (!category?.name) {
      continue
    }

    const path = getCategoryPath({
      category: category as HttpTypes.StoreProductCategory,
      categories,
    }).filter((item) => Boolean(item.name))

    if (!path.length) {
      continue
    }

    const key = path.map((item) => item.handle || item.id).join("/")
    pathsByKey.set(key, path)
  }

  return (
    Array.from(pathsByKey.entries())
      .sort(([firstKey, firstPath], [secondKey, secondPath]) => {
        if (firstPath.length !== secondPath.length) {
          return secondPath.length - firstPath.length
        }

        return firstKey < secondKey ? -1 : firstKey > secondKey ? 1 : 0
      })
      .at(0)?.[1] ?? []
  )
}
