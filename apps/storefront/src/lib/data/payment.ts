"use server"

import {
  isSepIssuanceFailedError,
  parseSepBlockedRetry,
  type SepBlockedRetry,
} from "@lib/api/services/sep-retry"
import { ApiError } from "@lib/api"
import {
  isCartQuoteConflictPayload,
  type CartQuoteConflictPayload,
} from "@lib/api/services/carts"
import {
  paymentService,
  SEP_AMOUNT_OUT_OF_RANGE_CODE,
} from "@lib/api/services/payment"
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

export type InitiateSepCheckoutResult =
  | SepBlockedRetry
  | ({
      status: "ready" | "pending" | "completed"
      result_id: string | null
      payment_url: string | null
      checkout_outcome?: Awaited<ReturnType<typeof paymentService.initiateSepPayment>>["checkout_outcome"]
    })
  | {
      status: "quote_changed"
      conflict: CartQuoteConflictPayload
    }
  | {
      status: "amount_out_of_range"
    }
  | {
      status: "sep_issuance_failed"
    }

export async function initiateSepCheckout(
  cartId: string,
  quoteRevision?: string,
  fields?: string,
): Promise<InitiateSepCheckoutResult> {
  const headers = await getStoreRequestHeaders()
  try {
    const response = await paymentService.initiateSepPayment(
      cartId,
      quoteRevision ? { quote_revision: quoteRevision } : {},
      {
        headers,
        params: fields ? { fields } : undefined,
      },
    )
    const outcome = response.checkout_outcome
    if (outcome?.method === "wallet" && outcome.status === "confirmed" && outcome.order_id) {
      await clearActiveCartIfMatching(cartId)
    }
    return response
  } catch (error: unknown) {
    if (isSepIssuanceFailedError(error)) {
      return { status: "sep_issuance_failed" }
    }
    const blocked = parseSepBlockedRetry(error)
    if (blocked) return blocked
    if (
      error instanceof ApiError &&
      error.status === 409 &&
      isCartQuoteConflictPayload(error.details)
    ) {
      return {
        status: "quote_changed",
        conflict: error.details,
      }
    }
    if (
      error instanceof ApiError &&
      error.status === 400 &&
      error.code === SEP_AMOUNT_OUT_OF_RANGE_CODE
    ) {
      return { status: "amount_out_of_range" }
    }
    throw error
  }
}

export type InitiateJibimoSessionResult =
  | {
      status: "ready"
      payment_url: string
    }
  | {
      status: "quote_changed"
      conflict: CartQuoteConflictPayload
    }

export async function initiateJibimoCheckoutSession(
  paymentCollectionId: string,
  cartId: string,
  quoteRevision: string,
): Promise<InitiateJibimoSessionResult> {
  const headers = await getStoreRequestHeaders()
  try {
    const paymentResponse = await paymentService.initiatePaymentSession(
      paymentCollectionId,
      {
        provider_id: "pp_jibimo_jibimo",
        data: { cart_id: cartId, quote_revision: quoteRevision },
      },
      {
        headers,
        params: { fields: "*payment_sessions" },
      },
    )
    const paymentUrl =
      paymentResponse.payment_collection?.payment_sessions?.find(
        (session) => session.provider_id === "pp_jibimo_jibimo",
      )?.data?.payment_url

    if (typeof paymentUrl !== "string" || !paymentUrl) {
      throw new Error("Missing Jibimo payment URL")
    }

    return {
      status: "ready",
      payment_url: paymentUrl,
    }
  } catch (error: unknown) {
    if (
      error instanceof ApiError &&
      error.status === 409 &&
      isCartQuoteConflictPayload(error.details)
    ) {
      return {
        status: "quote_changed",
        conflict: error.details,
      }
    }
    throw error
  }
}
