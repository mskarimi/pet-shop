import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { HttpTypes } from "@medusajs/types"
import { getStoreRequestHeaders } from "@lib/data/cookies"
import { createQueryClient } from "@lib/react-query"
import {
  homeCategoriesQueryOptions,
  homeNewestProductsQueryOptions,
} from "@queries/home"

import { HomeContent } from "./home-content"
import { CheckoutCapabilities } from "./sections/checkout-capabilities"
import { HomeFaqSection } from "./sections/home-faq-section"

export async function HomeView({
  countryCode: _countryCode,
  region,
}: {
  countryCode: string
  region: HttpTypes.StoreRegion
}) {
  const queryClient = createQueryClient()
  const headers = await getStoreRequestHeaders()
  const categoryOptions = homeCategoriesQueryOptions()
  const productOptions = homeNewestProductsQueryOptions(region.id, { headers })

  await Promise.allSettled([
    queryClient.fetchQuery(categoryOptions),
    queryClient.fetchQuery(productOptions),
  ])

  return (
    <div className="min-h-screen bg-background pb-20 small:pb-0">
      <HydrationBoundary state={dehydrate(queryClient)}>
        <HomeContent regionId={region.id} />
      </HydrationBoundary>
      <HomeFaqSection />
      <CheckoutCapabilities />
    </div>
  )
}
