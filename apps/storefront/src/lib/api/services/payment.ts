import { apiGet, apiPost, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export const SEP_AMOUNT_OUT_OF_RANGE_CODE = "sep_amount_out_of_range"

export type StorePaymentProviderWithLimits = HttpTypes.StorePaymentProvider & {
  min_amount?: number
  max_amount?: number
}

export type StorePaymentProviderListResponse = Omit<
  HttpTypes.StorePaymentProviderListResponse,
  "payment_providers"
> & {
  payment_providers: StorePaymentProviderWithLimits[]
}

export type PaymentResultStatus =
  | "success"
  | "failed"
  | "canceled"
  | "expired"
  | "pending"
  | "unknown"
  | "wallet_credited"
  | "review"
  | "unpaid"

export type PaymentResultPayment = {
  provider: string
  amount: number | null
  currency_code: string | null
  reference_id: string | null
  tracking_id: string | null
  order_id: string | null
  cart_id?: string | null
}

export type PaymentResultResponse = {
  success: boolean
  status: PaymentResultStatus
  message: string
  tracking_id?: string
  bank_tracking_id?: string | null
  payment_review_required?: boolean
  payment?: PaymentResultPayment
}

export type CompletedCheckoutOutcome = {
  method: "sep" | "wallet" | "jibimo" | null
  status: "confirmed" | "pending" | "review"
  order_id: string | null
  result_id: string | null
}

export const paymentService = {
  listPaymentProviders: (regionId: string, config?: ApiRequestOptions) =>
    apiGet<StorePaymentProviderListResponse>(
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
  initiateSepPayment: (
    cartId: string,
    body: { quote_revision?: string } = {},
    config?: ApiRequestOptions,
  ) =>
    apiPost<{
      status: "ready" | "pending" | "completed"
      result_id: string | null
      payment_url: string | null
      checkout_outcome?: CompletedCheckoutOutcome
    }, { quote_revision?: string }>(
      `/store/carts/${encodeURIComponent(cartId)}/sep-payment`,
      body,
      config,
    ),
  retrievePaymentResult: (resultId: string, config?: ApiRequestOptions) =>
    apiGet<PaymentResultResponse>(
      `/store/payment/results/${encodeURIComponent(resultId)}`,
      config,
    ),
}
