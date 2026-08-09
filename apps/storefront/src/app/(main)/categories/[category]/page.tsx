import { Metadata } from "next"
import { headers } from "next/headers"
import { notFound } from "next/navigation"

import { IRAN_COUNTRY_CODE } from "@lib/constants"
import { getCategoryByHandle } from "@lib/data/categories"
import { t } from "@lib/i18n"
import { createQueryClient } from "@lib/react-query"
import { isCrawlerRequest } from "@lib/server/is-crawler"
import {
  categoryByHandleQueryOptions,
  categoryHierarchyQueryOptions,
} from "@queries/categories"
import CategoryTemplate from "@views/category"
import type { SortOptions } from "@views/category/components/sidebar-sort-filter"

export const dynamic = "force-dynamic"
export const dynamicParams = true

type Props = {
  params: Promise<{ category: string }>
  searchParams: Promise<{
    sortBy?: SortOptions
    category?: string
  }>
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params
  try {
    const productCategory = await getCategoryByHandle([params.category])

    const title = t("metadata.category.title", { title: productCategory.name })
    const description =
      productCategory.description ??
      t("metadata.category.description", { title })

    return {
      title,
      description,
      alternates: {
        canonical: params.category,
      },
    }
  } catch {
    notFound()
  }
}

export default async function CategoryPage(props: Props) {
  const searchParams = await props.searchParams
  const params = await props.params
  const { sortBy, category: selectedCategoryHandle } = searchParams

  const queryClient = createQueryClient()
  const [productCategory, productCategories, requestHeaders] =
    await Promise.all([
      queryClient.fetchQuery(categoryByHandleQueryOptions(params.category)),
      queryClient.fetchQuery(categoryHierarchyQueryOptions()),
      headers(),
    ])
  const isCrawler = isCrawlerRequest(requestHeaders)

  if (!productCategory) {
    notFound()
  }

  return (
    <CategoryTemplate
      category={productCategory}
      categories={productCategories}
      sortBy={sortBy}
      selectedCategoryHandle={selectedCategoryHandle}
      countryCode={IRAN_COUNTRY_CODE}
      isCrawler={isCrawler}
    />
  )
}
