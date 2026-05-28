import { apiGet, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export const regionService = {
  list: (config?: ApiRequestOptions) =>
    apiGet<{ regions: HttpTypes.StoreRegion[] }>("/store/regions", config),
  retrieve: (id: string, config?: ApiRequestOptions) =>
    apiGet<{ region: HttpTypes.StoreRegion }>(`/store/regions/${id}`, config),
}
