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

const storefrontBaseUrl = (): string => {
  const configured =
    process.env.STOREFRONT_PAYMENT_RESULT_URL ??
    process.env.PUBLIC_STOREFRONT_URL ??
    process.env.STORE_FRONTEND_URL ??
    process.env.FRONTEND_URL ??
    process.env.STORE_CORS?.split(",").map((value) => value.trim()).find(Boolean) ??
    "http://localhost:3000/payment-result"

  const url = new URL(configured)
  url.pathname = "/payment-result"
  url.search = ""
  url.hash = ""
  return url.toString()
}

export type WalletTopUpRedirectStatus = "success" | "failed" | "cancelled" | "pending"

export const buildWalletTopUpResultRedirectUrl = (input: {
  status: WalletTopUpRedirectStatus
  topUpId?: string | null
  reference?: string | null
}): string => {
  const url = new URL(storefrontBaseUrl())
  url.searchParams.set("type", "wallet_top_up")
  url.searchParams.set("status", input.status)
  if (input.topUpId) url.searchParams.set("top_up_id", input.topUpId)
  if (input.reference) url.searchParams.set("reference", input.reference)
  return url.toString()
}
