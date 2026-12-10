"use server"

import { paymentService } from "@lib/api/services/payment"
import { clearActiveCartIfMatching } from "./cart"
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

export async function retrieveOwnedPaymentResult(resultId: string) {
  const headers = await getStoreRequestHeaders()
  return paymentService.retrievePaymentResult(resultId, { headers })
}

export async function clearConfirmedPaymentCart(resultId: string) {
  const result = await retrieveOwnedPaymentResult(resultId)
  if (result.status !== "success" || !result.payment?.order_id || !result.payment.cart_id) {
    return false
  }
  return clearActiveCartIfMatching(result.payment.cart_id)
}

export async function initiateSepCheckout(cartId: string) {
  const headers = await getStoreRequestHeaders()
  const response = await paymentService.initiateSepPayment(cartId, { headers })
  const outcome = response.checkout_outcome
  if (outcome?.method === "wallet" && outcome.status === "confirmed" && outcome.order_id) {
    await clearActiveCartIfMatching(cartId)
  }
  return response
}
