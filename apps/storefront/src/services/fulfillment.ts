import { apiGet, apiPost, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export type CalculateShippingOptionBody = {
  cart_id: string
  data?: Record<string, unknown>
}

export const fulfillmentService = {
  listShippingOptions: (
    params: { cart_id?: string },
    config?: ApiRequestOptions,
  ) =>
    apiGet<HttpTypes.StoreShippingOptionListResponse>(
      "/store/shipping-options",
      {
        ...config,
        params,
      },
    ),
  calculateShippingOption: (
    optionId: string,
    body: CalculateShippingOptionBody,
    config?: ApiRequestOptions,
  ) =>
    apiPost<
      { shipping_option: HttpTypes.StoreCartShippingOption },
      CalculateShippingOptionBody
    >(`/store/shipping-options/${optionId}/calculate`, body, config),
}
