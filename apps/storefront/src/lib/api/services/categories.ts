import { apiGet, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export type CategoryListParams = Record<string, unknown>

export const categoryService = {
  list: (params?: CategoryListParams, config?: ApiRequestOptions) =>
    apiGet<{ product_categories: HttpTypes.StoreProductCategory[] }>(
      "/store/product-categories",
      {
        ...config,
        params,
      },
    ),
}
