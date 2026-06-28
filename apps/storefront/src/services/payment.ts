import { apiGet, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"
import type { PaymentResultResponse } from "@views/payment-result/types"

export const paymentService = {
  listPaymentProviders: (regionId: string, config?: ApiRequestOptions) =>
    apiGet<HttpTypes.StorePaymentProviderListResponse>(
      "/store/payment-providers",
      {
        ...config,
        params: { region_id: regionId },
      },
    ),
  retrievePaymentResult: (resultId: string, config?: ApiRequestOptions) =>
    apiGet<PaymentResultResponse>(
      `/store/payment/results/${encodeURIComponent(resultId)}`,
      config,
    ),
}
