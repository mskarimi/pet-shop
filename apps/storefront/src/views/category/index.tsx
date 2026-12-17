import { notFound } from "next/navigation"

import { Breadcrumb } from "@components/ui"
import {
  categoryPathToBreadcrumbItems,
  getCategoryPath,
} from "@lib/breadcrumbs"
import { t } from "@lib/i18n"
import {
  flattenCategories,
  getCategoryHref,
  getCategoryTree,
} from "@lib/util/category-navigation"
import type { SortOptions } from "types/category-sort"
import { DEFAULT_CATEGORY_SORT } from "./constants"
import { CategoryProductsSection } from "@views/category/sections"
import type { CategoryTemplateProps } from "./types"
import { getDescendants } from "./utils"

const isValidCategorySort = (value: unknown): value is SortOptions =>
  value === "created_at" || value === "price_asc" || value === "price_desc"

export default async function CategoryTemplate({
  category,
  categories,
  sortBy,
  selectedCategoryHandle,
  countryCode,
  isCrawler,
}: CategoryTemplateProps) {
  const validatedSort = isValidCategorySort(sortBy) ? sortBy : undefined
  const sort = validatedSort ?? DEFAULT_CATEGORY_SORT

  if (!countryCode) notFound()

  const categoryTree = getCategoryTree(
    categories.length ? categories : category ? [category] : [],
  )
  const allCategories = flattenCategories(categoryTree)
  const currentCategory = category
    ? (allCategories.find((item) => item.id === category.id) ?? category)
    : undefined
  const selectedCategory =
    currentCategory && selectedCategoryHandle
      ? getDescendants(currentCategory).find(
          (item) => item.handle === selectedCategoryHandle,
        )
      : undefined
  const activeCategory = selectedCategory ?? currentCategory
  const categoryPath = activeCategory
    ? getCategoryPath({ category: activeCategory, categories: allCategories })
    : []
  const rootHandle = categoryPath[0]?.handle
  const breadcrumbItems = activeCategory
    ? [
        { label: t("navigation.home"), href: "/" },
        ...categoryPathToBreadcrumbItems({
          path: categoryPath,
          current: true,
          hrefForCategory: (item) =>
            rootHandle && item.handle
              ? getCategoryHref({
                  rootHandle,
                  categoryHandle: item.handle,
                  searchParams: new URLSearchParams(
                    validatedSort ? { sortBy: validatedSort } : undefined,
                  ),
                })
              : undefined,
        }),
      ]
    : []

  return (
    <main
      className="content-container py-6"
      data-testid="category-container"
      dir="rtl"
    >
      {breadcrumbItems.length ? (
        <Breadcrumb
          items={breadcrumbItems}
          ariaLabel={t("breadcrumb.ariaLabel")}
          className="mb-6"
        />
      ) : null}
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
