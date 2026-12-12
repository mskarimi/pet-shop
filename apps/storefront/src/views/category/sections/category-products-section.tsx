import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { flattenCategories, getCategoryTree } from "@lib/util/category-navigation"

import { getPrefetchedCategoryProducts } from "../services"
import type { CategoryTemplateProps } from "../types"
import { getDescendants } from "../utils"
import CategoryProductGrid from "../components/category-product-grid"
import CategorySidebar from "../components/category-sidebar"

type CategoryProductsSectionProps = Omit<
  CategoryTemplateProps,
  "countryCode"
> & {
  countryCode: string
  sortBy: NonNullable<CategoryTemplateProps["sortBy"]>
}

export async function CategoryProductsSection({
  category,
  categories,
  countryCode,
  selectedCategoryHandle,
  sortBy,
  isCrawler,
}: CategoryProductsSectionProps) {
  const categoryTree = getCategoryTree(
    categories.length ? categories : category ? [category] : [],
  )
  const allCategories = flattenCategories(categoryTree)
  const currentCategory = category
    ? (allCategories.find((item) => item.id === category.id) ?? category)
    : undefined
  const descendants = currentCategory
    ? getDescendants(currentCategory)
    : allCategories
  const selectedCategory = selectedCategoryHandle
    ? descendants.find((child) => child.handle === selectedCategoryHandle)
    : undefined
  const activeCategory = selectedCategory ?? category
  const prefetchedProducts = await getPrefetchedCategoryProducts({
    categoryId: activeCategory?.id,
    countryCode,
    sortBy,
  })

  if (!prefetchedProducts) {
    return null
  }

  return (
    <div className="flex flex-col gap-6 small:flex-row small:items-start">
      <CategorySidebar
        categories={
          categories.length
            ? categories
            : category
              ? flattenCategories([category])
              : []
        }
        currentCategoryHandle={category?.handle}
        selectedCategoryHandle={selectedCategory?.handle}
        sortBy={sortBy}
      />

      <section className="min-w-0 flex-1">
        <HydrationBoundary state={dehydrate(prefetchedProducts.queryClient)}>
          <CategoryProductGrid
            key={`${activeCategory?.id ?? "all"}-${sortBy}`}
            categoryId={activeCategory?.id}
            regionId={prefetchedProducts.region.id}
            sortBy={sortBy}
            isCrawler={isCrawler}
          />
        </HydrationBoundary>
      </section>
    </div>
  )
}
