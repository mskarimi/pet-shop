export const buildPaymentResultRedirectUrl = (resultId: string): string => {
  const base = process.env.STOREFRONT_PAYMENT_RESULT_URL ?? "http://localhost:3000/checkout/payment-result"
  const url = new URL(base)
  url.searchParams.set("result_id", resultId)
  return url.toString()
}

export const buildGatewayFailureRedirectUrl = (reason?: string): string => {
  const base = process.env.STOREFRONT_PAYMENT_FAILURE_URL ?? process.env.STOREFRONT_PAYMENT_RESULT_URL ?? "http://localhost:3000/checkout/payment-result"
  const url = new URL(base)
  if (reason) url.searchParams.set("reason", reason)
  return url.toString()
}
