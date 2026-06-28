import { apiGet, apiPost, ApiRequestOptions } from "@lib/api"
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
  createPaymentCollection: (
    body: HttpTypes.StoreCreatePaymentCollection,
    config?: ApiRequestOptions,
  ) =>
    apiPost<
      HttpTypes.StorePaymentCollectionResponse,
      HttpTypes.StoreCreatePaymentCollection
    >("/store/payment-collections", body, config),
  initiatePaymentSession: (
    paymentCollectionId: string,
    body: HttpTypes.StoreInitializePaymentSession,
    config?: ApiRequestOptions,
  ) =>
    apiPost<
      HttpTypes.StorePaymentCollectionResponse,
      HttpTypes.StoreInitializePaymentSession
    >(
      `/store/payment-collections/${paymentCollectionId}/payment-sessions`,
      body,
      config,
    ),
  retrievePaymentResult: (resultId: string, config?: ApiRequestOptions) =>
    apiGet<PaymentResultResponse>(
      `/store/payment/results/${encodeURIComponent(resultId)}`,
      config,
    ),
}
