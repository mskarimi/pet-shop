import { apiGet, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export const variantService = {
  retrieve: (
    variantId: string,
    params?: HttpTypes.FindParams,
    config?: ApiRequestOptions,
  ) =>
    apiGet<{ variant: HttpTypes.StoreProductVariant }>(
      `/store/product-variants/${variantId}`,
      {
        ...config,
        params,
      },
    ),
}
