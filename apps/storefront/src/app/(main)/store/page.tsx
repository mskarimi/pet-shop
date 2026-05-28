import { Metadata } from "next"

import { IRAN_COUNTRY_CODE } from "@lib/constants"
import { t } from "@lib/i18n"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import StoreTemplate from "@modules/store/templates"

export const metadata: Metadata = {
  title: t("metadata.store.title"),
  description: t("metadata.store.description"),
}

type Params = {
  searchParams: Promise<{
    sortBy?: SortOptions
    page?: string
  }>
}

export default async function StorePage(props: Params) {
  const searchParams = await props.searchParams
  const { sortBy, page } = searchParams

  return (
    <StoreTemplate sortBy={sortBy} page={page} countryCode={IRAN_COUNTRY_CODE} />
  )
}
