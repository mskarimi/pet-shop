import { Metadata } from "next"
import { headers } from "next/headers"

import { IRAN_COUNTRY_CODE } from "@lib/constants"
import { t } from "@lib/i18n"
import { createQueryClient } from "@lib/react-query"
import { isCrawlerRequest } from "@lib/server/is-crawler"
import { categoryHierarchyQueryOptions } from "@queries/categories"
import type { SortOptions } from "@views/category/components/sidebar-sort-filter"
import CategoryTemplate from "@views/category"

export const metadata: Metadata = {
  title: t("metadata.categories.title"),
  description: t("metadata.categories.description"),
  alternates: {
    canonical: "categories",
  },
}

type Props = {
  searchParams: Promise<{
    sortBy?: SortOptions
  }>
}

export default async function CategoriesPage(props: Props) {
  const searchParams = await props.searchParams
  const { sortBy } = searchParams
  const queryClient = createQueryClient()
  const [productCategories, requestHeaders] = await Promise.all([
    queryClient.fetchQuery(categoryHierarchyQueryOptions()),
    headers(),
  ])
  const isCrawler = isCrawlerRequest(requestHeaders)

  return (
    <CategoryTemplate
      categories={productCategories}
      sortBy={sortBy}
      countryCode={IRAN_COUNTRY_CODE}
      isCrawler={isCrawler}
    />
  )
}
