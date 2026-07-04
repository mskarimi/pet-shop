import { apiGet, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export type ProductListParams = HttpTypes.FindParams &
  HttpTypes.StoreProductListParams

export type ProductListResponse = {
  products: HttpTypes.StoreProduct[]
  count: number
}

export const productService = {
  list: (params?: ProductListParams, config?: ApiRequestOptions) =>
    apiGet<ProductListResponse>("/store/products", {
      ...config,
      params,
    }),
}
