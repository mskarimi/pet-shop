"use server"

import { paymentService } from "@lib/api/services/payment"
import { getStoreRequestHeaders } from "./cookies"

export const listCartPaymentMethods = async (regionId: string) => {
  const headers = await getStoreRequestHeaders()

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
