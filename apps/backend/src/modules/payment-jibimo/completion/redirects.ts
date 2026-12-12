import {
  STOREFRONT_PAYMENT_RESULT_PATH,
  validateStorefrontPublicOrigin,
} from "../../payment-sep/jibimo-client"

const readEnv = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

const DEFAULT_STOREFRONT_ORIGIN = "http://localhost:8000"

export const resolveStorefrontPaymentResultUrl = (options?: {
  forceCanonicalRoute?: boolean
}): URL => {
  const canonicalOrigin = readEnv(process.env.STOREFRONT_PUBLIC_ORIGIN)
  if (canonicalOrigin !== undefined) {
    const validated = validateStorefrontPublicOrigin(canonicalOrigin, {
      allowTestLoopbackHttp: true,
    })
    return new URL(STOREFRONT_PAYMENT_RESULT_PATH, validated)
  }

  // Deprecated compatibility fallback while environments migrate to STOREFRONT_PUBLIC_ORIGIN.
  const legacyResultUrl = readEnv(process.env.STOREFRONT_PAYMENT_RESULT_URL)
  if (legacyResultUrl !== undefined) {
    const url = new URL(legacyResultUrl)
    if (options?.forceCanonicalRoute) {
      url.pathname = STOREFRONT_PAYMENT_RESULT_PATH
      url.search = ""
      url.hash = ""
    }
    return url
  }

  // Deprecated origin fallbacks retained until consumer migration is verified.
  const legacyOrigin =
    readEnv(process.env.PUBLIC_STOREFRONT_URL) ??
    readEnv(process.env.STORE_FRONTEND_URL) ??
    readEnv(process.env.FRONTEND_URL) ??
    readEnv(process.env.STORE_CORS)?.split(",").map((value) => value.trim()).find(Boolean)

  if (legacyOrigin !== undefined) {
    const url = new URL(legacyOrigin)
    url.pathname = STOREFRONT_PAYMENT_RESULT_PATH
    url.search = ""
    url.hash = ""
    return url
  }

  return new URL(STOREFRONT_PAYMENT_RESULT_PATH, DEFAULT_STOREFRONT_ORIGIN)
}

export const buildPaymentResultRedirectUrl = (resultId: string): string => {
  const url = resolveStorefrontPaymentResultUrl()
  url.searchParams.set("result_id", resultId)
  return url.toString()
}

export type WalletTopUpRedirectStatus = "success" | "failed" | "cancelled" | "pending"

export const buildWalletTopUpResultRedirectUrl = (input: {
  status: WalletTopUpRedirectStatus
  topUpId?: string | null
  reference?: string | null
}): string => {
  const url = resolveStorefrontPaymentResultUrl({ forceCanonicalRoute: true })
  url.search = ""
  url.hash = ""
  url.searchParams.set("type", "wallet_top_up")
  url.searchParams.set("status", input.status)
  if (input.topUpId) url.searchParams.set("top_up_id", input.topUpId)
  if (input.reference) url.searchParams.set("reference", input.reference)
  return url.toString()
}
