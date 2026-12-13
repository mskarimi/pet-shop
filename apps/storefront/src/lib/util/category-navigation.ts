import type { HttpTypes } from "@medusajs/types"

import type { NavbarCategory } from "@lib/data/navbar-category-snapshot"

export type CategoryTreeOptions = {
  excludeOrphans?: boolean
  useParentCategoryObject?: boolean
}

type SortableCategory = {
  name: string
  rank?: number | null
  category_children?: SortableCategory[]
}

const getNonEmptyString = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined

/**
 * Recursively sorts category trees by rank ascending, then Persian locale name,
 * without mutating the input array or nodes.
 */
export const sortCategoryTree = <T extends SortableCategory>(
  categories: T[],
): T[] =>
  categories
    .map((category) => ({
      ...category,
      category_children: sortCategoryTree(
        (category.category_children ?? []) as T[],
      ),
    }))
    .sort((first, second) => {
      const firstRank = first.rank ?? Number.MAX_SAFE_INTEGER
      const secondRank = second.rank ?? Number.MAX_SAFE_INTEGER

      return (
        firstRank - secondRank || first.name.localeCompare(second.name, "fa")
      )
    })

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

const collectCategoryGraph = (
  categories: HttpTypes.StoreProductCategory[],
  { useParentCategoryObject = false }: { useParentCategoryObject?: boolean } = {},
) => {
  const categoriesById = new Map<string, HttpTypes.StoreProductCategory>()
  const declaredParentIds = new Map<string, string>()
  const parentIdsByChildId = new Map<string, string>()
  const visitedObjects = new WeakSet<object>()
  const activeBranch = new Set<string>()

  const visit = (category: HttpTypes.StoreProductCategory) => {
    if (
      !category ||
      typeof category !== "object" ||
      visitedObjects.has(category)
    ) {
      return
    }

    const categoryId = getNonEmptyString(category.id)
    if (!categoryId || activeBranch.has(categoryId)) {
      return
    }

    visitedObjects.add(category)

    const existing = categoriesById.get(categoryId)
    if (!existing) {
      categoriesById.set(categoryId, {
        ...category,
        category_children: [],
      })
    } else {
      categoriesById.set(categoryId, {
        ...existing,
        ...category,
        parent_category_id:
          category.parent_category_id ?? existing.parent_category_id,
        rank: category.rank ?? existing.rank,
        name: category.name || existing.name,
        handle: category.handle || existing.handle,
        category_children: [],
      })
    }

    const declaredParentId = useParentCategoryObject
      ? (getNonEmptyString(category.parent_category_id) ??
        getNonEmptyString(category.parent_category?.id))
      : getNonEmptyString(category.parent_category_id)

    if (declaredParentId && !declaredParentIds.has(categoryId)) {
      declaredParentIds.set(categoryId, declaredParentId)
    }

    activeBranch.add(categoryId)
    category.category_children?.forEach((child) => {
      const childId = getNonEmptyString(child?.id)
      if (childId && !parentIdsByChildId.has(childId)) {
        parentIdsByChildId.set(childId, categoryId)
      }
      visit(child)
    })
    activeBranch.delete(categoryId)
  }

  categories.forEach(visit)

  return {
    categoriesById,
    declaredParentIds,
    parentIdsByChildId,
  }
}

const buildCategoryTreeWithStats = (
  categories: HttpTypes.StoreProductCategory[],
  options: CategoryTreeOptions = {},
) => {
  const { categoriesById, declaredParentIds, parentIdsByChildId } =
    collectCategoryGraph(categories, {
      useParentCategoryObject: options.useParentCategoryObject ?? false,
    })

  const childIds = new Set<string>()
  const attachedChildrenByParent = new Map<string, Set<string>>()

  const wouldCreateCycle = (categoryId: string, parentId: string) => {
    const visited = new Set<string>()
    let currentParentId: string | undefined = parentId

    while (currentParentId && !visited.has(currentParentId)) {
      if (currentParentId === categoryId) {
        return true
      }

      visited.add(currentParentId)
      currentParentId =
        declaredParentIds.get(currentParentId) ??
        parentIdsByChildId.get(currentParentId)
    }

    return false
  }

  categoriesById.forEach((treeCategory, categoryId) => {
    const parentId =
      declaredParentIds.get(categoryId) ?? parentIdsByChildId.get(categoryId)
    const parent = parentId ? categoriesById.get(parentId) : undefined

    if (
      !parent ||
      childIds.has(categoryId) ||
      wouldCreateCycle(categoryId, parent.id)
    ) {
      return
    }

    let parentChildIds = attachedChildrenByParent.get(parent.id)
    if (!parentChildIds) {
      parentChildIds = new Set<string>()
      attachedChildrenByParent.set(parent.id, parentChildIds)
    }

    if (parentChildIds.has(categoryId)) {
      return
    }

    parentChildIds.add(categoryId)
    parent.category_children?.push(treeCategory)
    childIds.add(categoryId)
  })

  const roots: HttpTypes.StoreProductCategory[] = []
  let excludedOrphanCount = 0

  categoriesById.forEach((category, categoryId) => {
    if (childIds.has(categoryId)) {
      return
    }

    const hasDeclaredParent =
      declaredParentIds.has(categoryId) || parentIdsByChildId.has(categoryId)

    if (options.excludeOrphans && hasDeclaredParent) {
      excludedOrphanCount += 1
      return
    }

    roots.push(category)
  })

  return {
    roots,
    excludedOrphanCount,
  }
}

export const getCategoryTree = (
  categories: HttpTypes.StoreProductCategory[],
  options?: CategoryTreeOptions,
) => buildCategoryTreeWithStats(categories, options).roots

const toNavbarCategory = (
  category: HttpTypes.StoreProductCategory,
): NavbarCategory | null => {
  const id = getNonEmptyString(category.id)
  const name = getNonEmptyString(category.name)
  const handle = getNonEmptyString(category.handle)

  if (!id || !name || !handle) {
    return null
  }

  const children = (category.category_children ?? [])
    .map(toNavbarCategory)
    .filter((child): child is NavbarCategory => child !== null)

  return {
    id,
    name,
    handle,
    rank:
      typeof category.rank === "number" && Number.isFinite(category.rank)
        ? category.rank
        : null,
    parent_category_id:
      getNonEmptyString(category.parent_category_id) ??
      getNonEmptyString(category.parent_category?.id) ??
      null,
    category_children: children,
  }
}

/**
 * Builds the Header's ordered, serializable root-category tree while preventing
 * orphaned child categories whose parent is missing from becoming top-level links.
 */
export const buildNavbarCategoryTreeWithStats = (
  categories: HttpTypes.StoreProductCategory[],
): { tree: NavbarCategory[]; excludedOrphanCount: number } => {
  const { roots, excludedOrphanCount } = buildCategoryTreeWithStats(
    categories,
    { excludeOrphans: true, useParentCategoryObject: true },
  )

  const navbarRoots = roots
    .map(toNavbarCategory)
    .filter((category): category is NavbarCategory => category !== null)

  return {
    tree: sortCategoryTree(navbarRoots),
    excludedOrphanCount,
  }
}

export const getNavbarCategoryTree = (
  categories: HttpTypes.StoreProductCategory[],
): NavbarCategory[] => buildNavbarCategoryTreeWithStats(categories).tree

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
