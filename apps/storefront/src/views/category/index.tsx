import { notFound } from "next/navigation"

import { listProducts } from "@lib/data/products"
import { getRegion } from "@lib/data/regions"
import { HttpTypes } from "@medusajs/types"
import RefinementList from "@modules/store/components/refinement-list"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import CategoryProductGrid from "./components/category-product-grid"
import CategorySidebar from "./components/category-sidebar"

const PRODUCT_LIMIT = 12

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

  const {
    response: { products, count },
  } = await listProducts({
    pageParam: 1,
    queryParams: {
      limit: PRODUCT_LIMIT,
      category_id: [activeCategory.id],
      order: sort === "created_at" ? "created_at" : undefined,
    },
    countryCode,
  })

  return (
    <main
      className="content-container py-6"
      data-testid="category-container"
      dir="rtl"
    >
      <div className="flex flex-col gap-6 small:flex-row-reverse small:items-start">
        <CategorySidebar
          categories={
            categories.length ? categories : flattenCategories([category])
          }
          currentCategoryHandle={category.handle}
          selectedCategoryHandle={selectedCategory?.handle}
        />

        <section className="min-w-0 flex-1">
          <div className="mb-6 rounded-large border border-ui-border-base bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-4 medium:flex-row medium:items-start medium:justify-between">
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

              <RefinementList sortBy={sort} data-testid="sort-by-container" />
            </div>
          </div>

          <CategoryProductGrid
            categoryId={activeCategory.id}
            regionId={region.id}
            sortBy={sort}
            initialProducts={products}
            initialCount={count}
          />
        </section>
      </div>
    </main>
  )
}
