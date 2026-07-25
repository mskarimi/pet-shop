import { queryOptions, useQuery } from "@tanstack/react-query"

import type { ApiRequestOptions } from "@lib/api"
import { categoryService } from "@lib/api/services/categories"
import { productService } from "@lib/api/services/products"

import { queryKeys } from "./keys"

const HOME_CATEGORY_PARAMS = {
  fields:
    "*category_children, *products, *parent_category, *parent_category.parent_category",
  limit: 1000,
}

const HOME_NEWEST_PRODUCT_FIELDS =
  "*variants.calculated_price,+variants.inventory_quantity,*variants.images,+metadata,+tags,"

export const homeCategoriesQueryOptions = (config?: ApiRequestOptions) =>
  queryOptions({
    queryKey: queryKeys.categories.home,
    queryFn: () =>
      categoryService
        .list(HOME_CATEGORY_PARAMS, config)
        .then(({ product_categories }) => product_categories),
  })

export const homeNewestProductsQueryOptions = (
  regionId: string,
  config?: ApiRequestOptions,
) =>
  queryOptions({
    queryKey: queryKeys.products.homeNewest(regionId),
    queryFn: () =>
      productService
        .list(
          {
            fields: HOME_NEWEST_PRODUCT_FIELDS,
            limit: 8,
            order: "-created_at",
            region_id: regionId,
          },
          config,
        )
        .then(({ products }) => products),
  })

export const useHomeCategoriesQuery = () =>
  useQuery(homeCategoriesQueryOptions())

export const useHomeNewestProductsQuery = (regionId: string) =>
  useQuery(homeNewestProductsQueryOptions(regionId))
