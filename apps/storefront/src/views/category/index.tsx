import { notFound } from "next/navigation"

import { DEFAULT_CATEGORY_SORT } from "./constants"
import { CategoryProductsSection } from "./sections/category-products-section"
import type { CategoryTemplateProps } from "./types"

export default async function CategoryTemplate({
  category,
  categories,
  sortBy,
  selectedCategoryHandle,
  countryCode,
  isCrawler,
}: CategoryTemplateProps) {
  const sort = sortBy || DEFAULT_CATEGORY_SORT

  if (!countryCode) notFound()

  return (
    <main
      className="content-container py-6"
      data-testid="category-container"
      dir="rtl"
    >
      <CategoryProductsSection
        category={category}
        categories={categories}
        countryCode={countryCode}
        selectedCategoryHandle={selectedCategoryHandle}
        sortBy={sort}
        isCrawler={isCrawler}
      />
    </main>
  )
}
