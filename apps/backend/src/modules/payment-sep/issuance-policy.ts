import type { SepGatewayError } from "./jibimo-client"

export const SEP_PAYMENT_ISSUANCE_FAILED_CODE = "SEP_PAYMENT_ISSUANCE_FAILED"
export const SEP_PAYMENT_ISSUANCE_FAILED_MESSAGE_FA =
  "امکان انتقال به درگاه پرداخت بانکی وجود نداشت. لطفاً دوباره تلاش کنید."

/**
 * Classifies fresh gateway Request failures where no usable transaction ID
 * or payable URL was returned and the eligible attempt hold can be released.
 */
export function isDefinitiveSepIssuanceFailure(error: SepGatewayError | null): boolean {
  if (!error) return false
  return Boolean(
    error.requestNotSent ||
    error.outcome === "rejected" ||
    error.category === "timeout" ||
    error.category === "invalid_response" ||
    error.status === 400 ||
    error.status === 422,
  )
}
