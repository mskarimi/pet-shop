import { apiGet, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export const variantService = {
  retrieve: (
    variantId: string,
    params?: HttpTypes.SelectParams & HttpTypes.StoreProductPricingContext,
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
