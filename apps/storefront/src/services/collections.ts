import { apiGet, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export type CollectionListParams = Record<string, string>

export const collectionService = {
  retrieve: (id: string, config?: ApiRequestOptions) =>
    apiGet<{ collection: HttpTypes.StoreCollection }>(
      `/store/collections/${id}`,
      config,
    ),
  list: (params?: CollectionListParams, config?: ApiRequestOptions) =>
    apiGet<{ collections: HttpTypes.StoreCollection[]; count: number }>(
      "/store/collections",
      {
        ...config,
        params,
      },
    ),
}
