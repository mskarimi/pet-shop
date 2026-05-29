import { notFound } from "next/navigation"

import { getAuthHeaders } from "@lib/data/cookies"
import { getRegion } from "@lib/data/regions"
import { createQueryClient } from "@lib/react-query"
import { HttpTypes } from "@medusajs/types"
import type { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import { categoryProductsInfiniteQueryOptions } from "@queries/category-products"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"
import CategoryProductGrid from "./components/category-product-grid"
import CategorySidebar from "./components/category-sidebar"

type CategoryTemplateProps = {
  category: HttpTypes.StoreProductCategory
  categories: HttpTypes.StoreProductCategory[]
  sortBy?: SortOptions
  selectedCategoryHandle?: string
  countryCode: string
}

const flattenCategories = (categories: HttpTypes.StoreProductCategory[]) => {
  const result: HttpTypes.StoreProductCategory[] = []

  const visit = (category: HttpTypes.StoreProductCategory) => {
    result.push(category)
    category.category_children?.forEach(visit)
  }

  categories.forEach(visit)

  return result
}

const getDescendants = (category: HttpTypes.StoreProductCategory) => {
  const descendants: HttpTypes.StoreProductCategory[] = []

  const visit = (child: HttpTypes.StoreProductCategory) => {
    descendants.push(child)
    child.category_children?.forEach(visit)
  }

  category.category_children?.forEach(visit)

  return descendants
}

export default async function CategoryTemplate({
  category,
  categories,
  sortBy,
  selectedCategoryHandle,
  countryCode,
}: CategoryTemplateProps) {
  const sort = sortBy || "created_at"

  if (!category || !countryCode) notFound()

  const descendants = getDescendants(category)
  const selectedCategory = selectedCategoryHandle
    ? descendants.find((child) => child.handle === selectedCategoryHandle)
    : undefined
  const activeCategory = selectedCategory ?? category
  const region = await getRegion(countryCode)

  if (!region) {
    return null
  }

  const productQueryInput = {
    categoryId: activeCategory.id,
    regionId: region.id,
    sortBy: sort,
  }
  const queryClient = createQueryClient()

  await queryClient.prefetchInfiniteQuery(
    categoryProductsInfiniteQueryOptions(productQueryInput, {
      headers: await getAuthHeaders(),
    }),
  )

  return (
    <main
      className="content-container py-6"
      data-testid="category-container"
      dir="rtl"
    >
      <div className="flex flex-col gap-6 small:flex-row small:items-start">
        <CategorySidebar
          categories={
            categories.length ? categories : flattenCategories([category])
          }
          currentCategoryHandle={category.handle}
          selectedCategoryHandle={selectedCategory?.handle}
          sortBy={sort}
        />

        <section className="min-w-0 flex-1">
          <div className="mb-6 rounded-large border border-ui-border-base bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-4">
              <div className="text-right">
                <p className="text-sm text-ui-fg-muted">دسته‌بندی</p>
                <h1
                  className="mt-1 text-2xl-semi text-ui-fg-base"
                  data-testid="category-page-title"
                >
                  {activeCategory.name}
                </h1>
                {activeCategory.description && (
                  <p className="mt-3 max-w-3xl text-base-regular text-ui-fg-subtle">
                    {activeCategory.description}
                  </p>
                )}
              </div>
            </div>
          </div>

          <HydrationBoundary state={dehydrate(queryClient)}>
            <CategoryProductGrid
              categoryId={activeCategory.id}
              regionId={region.id}
              sortBy={sort}
            />
          </HydrationBoundary>
        </section>
      </div>
    </main>
  )
}
