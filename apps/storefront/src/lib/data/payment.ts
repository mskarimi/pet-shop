"use server"

import { paymentService } from "@services/payment"
import { getAuthHeaders } from "./cookies"

export const listCartPaymentMethods = async (regionId: string) => {
  const headers = {
    ...(await getAuthHeaders()),
  }

  return paymentService
    .listPaymentProviders(regionId, { headers })
    .then(({ payment_providers }) =>
      payment_providers.sort((a, b) => {
        return a.id > b.id ? 1 : -1
      }),
    )
    .catch(() => {
      return null
    })
}
