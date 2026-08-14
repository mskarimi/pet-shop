import type { StoreProductCategory } from "@lib/data/categories"

type NavbarCategoryDependencies = {
  listCategories: () => Promise<StoreProductCategory[]>
  getCategoryTree: (
    categories: StoreProductCategory[],
  ) => StoreProductCategory[]
  onEvent?: (event: string, details?: object) => void
}

export type NavbarCategoryAvailability =
  | { kind: "categories"; categories: StoreProductCategory[] }
  | { kind: "fallback"; categories: [] }

export const createNavbarCategoryLoader = ({
  listCategories: loadCategories,
  getCategoryTree: buildCategoryTree,
  onEvent = () => undefined,
}: NavbarCategoryDependencies) => {
  return async () => {
    onEvent("navbar_categories_upstream_request_started")

    try {
      const categories = await loadCategories()
      const categoryTree = buildCategoryTree(categories)

      onEvent("navbar_categories_upstream_request_succeeded", {
        raw_category_count: categories.length,
        root_category_count: categoryTree.length,
      })

      return categoryTree
    } catch {
      onEvent("navbar_categories_upstream_request_failed")

      // Keep the original failure out of Next's cache diagnostics: it can contain
      // upstream response details that must not be emitted from the shared layout.
      throw new Error("Navbar category request failed")
    }
  }
}

export const getNavbarCategoryAvailability = async (
  loadCategories: () => Promise<StoreProductCategory[]>,
  onFallback: () => void,
): Promise<NavbarCategoryAvailability> => {
  try {
    return { kind: "categories", categories: await loadCategories() }
  } catch {
    onFallback()
    return { kind: "fallback", categories: [] }
  }
}
