import { apiGet, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export const paymentService = {
  listPaymentProviders: (regionId: string, config?: ApiRequestOptions) =>
    apiGet<HttpTypes.StorePaymentProviderListResponse>(
      "/store/payment-providers",
      {
        ...config,
        params: { region_id: regionId },
      },
    ),
}
