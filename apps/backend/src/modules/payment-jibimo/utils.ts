import crypto from "node:crypto"

export const JIBIMO_PROVIDER_ID = "jibimo"
export const JIBIMO_PAYMENT_PROVIDER_ID = "pp_jibimo_jibimo"

export const toNumberAmount = (amount: unknown): number => {
  if (typeof amount === "number") return amount
  if (typeof amount === "string") return Number(amount)
  if (amount && typeof amount === "object" && "value" in amount) return Number((amount as { value: unknown }).value)
  return Number(amount)
}

export const createMockTrx = (seed?: string): string => {
  const hash = crypto.createHash("sha256").update(seed || crypto.randomUUID()).digest("hex").slice(0, 16)
  return `mock_jibimo_trx_${hash}`
}

export const appendQueryParam = (url: string, key: string, value: string): string => {
  const parsed = new URL(url)
  parsed.searchParams.set(key, value)
  return parsed.toString()
}

export const buildMockGatewayUrl = (backendPublicUrl: string, trx: string): string =>
  appendQueryParam(`${backendPublicUrl.replace(/\/$/, "")}/store/payment/gateways/jibimo/mock`, "trx", trx)

export const buildCallbackUrl = (backendPublicUrl: string): string =>
  `${backendPublicUrl.replace(/\/$/, "")}/store/payment/gateways/jibimo/callback`
