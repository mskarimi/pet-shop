import { apiGet, apiPost, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export type PaymentResultStatus =
  | "success"
  | "failed"
  | "canceled"
  | "expired"
  | "pending"
  | "unknown"

export type PaymentResultPayment = {
  provider: string
  amount: number | null
  currency_code: string | null
  reference_id: string | null
  tracking_id: string | null
  order_id: string | null
}

export type PaymentResultResponse = {
  success: boolean
  status: PaymentResultStatus
  message: string
  payment?: PaymentResultPayment
}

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
