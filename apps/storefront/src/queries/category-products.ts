import { ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"
import type { SortOptions } from "@views/category/components/refinement-list/sort-products"
import { productService } from "@services/products"
import { infiniteQueryOptions } from "@tanstack/react-query"

import { queryKeys } from "./keys"

export const CATEGORY_PRODUCT_LIMIT = 12

const CATEGORY_PRODUCT_FIELDS =
  "*variants.calculated_price,+variants.inventory_quantity,*variants.images,+metadata,+tags,"

export type CategoryProductsQueryInput = {
  categoryId?: string
  regionId: string
  sortBy: SortOptions
}

export type CategoryProductsPage = {
  products: HttpTypes.StoreProduct[]
  count: number
  nextPage: number | null
}

const getCategoryProductListParams = (
  input: CategoryProductsQueryInput,
  pageParam: number,
) => {
  const offset = (pageParam - 1) * CATEGORY_PRODUCT_LIMIT

  return {
    limit: CATEGORY_PRODUCT_LIMIT,
    offset,
    region_id: input.regionId,
    ...(input.categoryId ? { category_id: [input.categoryId] } : {}),
    order: input.sortBy === "created_at" ? "created_at" : undefined,
    fields: CATEGORY_PRODUCT_FIELDS,
  } satisfies HttpTypes.FindParams & HttpTypes.StoreProductListParams
}

export const fetchCategoryProductsPage = async ({
  config,
  input,
  pageParam,
}: {
  config?: ApiRequestOptions
  input: CategoryProductsQueryInput
  pageParam: number
}): Promise<CategoryProductsPage> => {
  const response = await productService.list(
    getCategoryProductListParams(input, pageParam),
    config,
  )
  const offset = (pageParam - 1) * CATEGORY_PRODUCT_LIMIT

  return {
    products: response.products,
    count: response.count,
    nextPage:
      response.count > offset + CATEGORY_PRODUCT_LIMIT ? pageParam + 1 : null,
  }
}

export const categoryProductsInfiniteQueryOptions = (
  input: CategoryProductsQueryInput,
  config?: ApiRequestOptions,
) =>
  infiniteQueryOptions({
    queryKey: queryKeys.products.categoryListing(input),
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      fetchCategoryProductsPage({
        config,
        input,
        pageParam,
      }),
    getNextPageParam: (lastPage) => lastPage.nextPage,
    staleTime: 30_000,
  })
