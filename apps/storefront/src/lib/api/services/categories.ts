import { apiGet, apiGetFromSameOrigin, ApiRequestOptions } from "@lib/api"
import type { NavbarCategoryRefreshResponse } from "@lib/data/navbar-category-snapshot"
import { HttpTypes } from "@medusajs/types"

export type CategoryListParams = Record<string, unknown>

export type CategoryListResponse = {
  product_categories: HttpTypes.StoreProductCategory[]
  count?: number
  offset?: number
  limit?: number
}

export const categoryService = {
  list: (params?: CategoryListParams, config?: ApiRequestOptions) =>
    apiGet<CategoryListResponse>("/store/product-categories", {
      ...config,
      params,
    }),
  refreshNavbar: (config?: ApiRequestOptions) =>
    apiGetFromSameOrigin<NavbarCategoryRefreshResponse>(
      "/api/app/navigation/categories",
      config,
    ),
}
