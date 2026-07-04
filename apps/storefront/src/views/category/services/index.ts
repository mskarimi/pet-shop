import { getStoreRequestHeaders } from "@lib/data/cookies"
import { getRegion } from "@lib/data/regions"
import { createQueryClient } from "@lib/react-query"
import {
  categoryProductsInfiniteQueryOptions,
  type CategoryProductsQueryInput,
} from "@queries/category-products"

export async function getPrefetchedCategoryProducts({
  categoryId,
  countryCode,
  sortBy,
}: {
  categoryId?: string
  countryCode: string
  sortBy: CategoryProductsQueryInput["sortBy"]
}) {
  const region = await getRegion(countryCode)

  if (!region) {
    return null
  }

  const queryClient = createQueryClient()

  await queryClient.prefetchInfiniteQuery(
    categoryProductsInfiniteQueryOptions(
      {
        categoryId,
        regionId: region.id,
        sortBy,
      },
      {
        headers: await getStoreRequestHeaders(),
      },
    ),
  )

  return { queryClient, region }
}
