import { Metadata } from "next"
import { notFound } from "next/navigation"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { t } from "@lib/i18n"
import { createQueryClient } from "@lib/react-query"
import { customerQueryOptions } from "@queries/customer-options"
import { iranRegionQueryOptions } from "@queries/region-options"
import { AddressesView } from "@views/addresses"

export const metadata: Metadata = {
  title: t("metadata.addresses.title"),
  description: t("metadata.addresses.description"),
}

export default async function Addresses() {
  const queryClient = createQueryClient()
  const customerOptions = customerQueryOptions()
  const regionOptions = iranRegionQueryOptions()

  await Promise.all([
    queryClient.prefetchQuery(customerOptions),
    queryClient.prefetchQuery(regionOptions),
  ])

  const customer = queryClient.getQueryData(customerOptions.queryKey)
  const region = queryClient.getQueryData(regionOptions.queryKey)

  if (!customer || !region) {
    notFound()
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <AddressesView />
    </HydrationBoundary>
  )
}
