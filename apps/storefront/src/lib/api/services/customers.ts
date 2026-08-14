import { apiGet, apiGetFromSameOrigin, ApiRequestOptions } from "@lib/api"
import { HttpTypes } from "@medusajs/types"

export const customerService = {
  retrieveMe: (params?: HttpTypes.FindParams, config?: ApiRequestOptions) =>
    apiGet<{ customer: HttpTypes.StoreCustomer }>("/store/customers/me", {
      ...config,
      params,
    }),
  retrieveMeFromBridge: (config?: ApiRequestOptions) =>
    apiGetFromSameOrigin<{ customer: HttpTypes.StoreCustomer }>(
      "/api/app/customer/me",
      config,
    ),
}
