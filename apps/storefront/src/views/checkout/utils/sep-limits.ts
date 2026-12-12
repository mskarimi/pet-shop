import type { StorePaymentProviderWithLimits } from "@lib/api/services/payment"

export type CheckoutPaymentMethod = "wallet" | "online" | "sep"

export type SepCheckoutBounds = {
  minAmount: number
  maxAmount: number
}

export type SepCheckoutDisabledReason =
  | "unavailable_in_region"
  | "bounds_loading"
  | "bounds_unavailable"
  | "quote_unavailable"
  | "below_min"
  | "above_max"

export type SepCheckoutEligibility = {
  availableInRegion: boolean
  eligible: boolean
  reason: SepCheckoutDisabledReason | null
  bounds: SepCheckoutBounds | null
}

export function extractSepCheckoutBounds(
  provider?: StorePaymentProviderWithLimits | null,
): SepCheckoutBounds | null {
  if (!provider) return null
  const minAmount = provider.min_amount
  const maxAmount = provider.max_amount
  if (
    typeof minAmount !== "number" ||
    !Number.isSafeInteger(minAmount) ||
    minAmount <= 0 ||
    typeof maxAmount !== "number" ||
    !Number.isSafeInteger(maxAmount) ||
    maxAmount < minAmount
  ) {
    return null
  }
  return { minAmount, maxAmount }
}

export function evaluateSepCheckoutEligibility(params: {
  provider: StorePaymentProviderWithLimits | null
  isProvidersLoading: boolean
  isProvidersError: boolean
  payableAmount: number | null
  isQuoteAvailable: boolean
}): SepCheckoutEligibility {
  if (params.isProvidersLoading) {
    return {
      availableInRegion: Boolean(params.provider),
      eligible: false,
      reason: params.provider ? "bounds_loading" : "unavailable_in_region",
      bounds: null,
    }
  }

  if (!params.provider) {
    return {
      availableInRegion: false,
      eligible: false,
      reason: "unavailable_in_region",
      bounds: null,
    }
  }

  const bounds = extractSepCheckoutBounds(params.provider)
  if (params.isProvidersError || !bounds) {
    return {
      availableInRegion: true,
      eligible: false,
      reason: "bounds_unavailable",
      bounds: null,
    }
  }

  if (
    !params.isQuoteAvailable ||
    typeof params.payableAmount !== "number" ||
    !Number.isSafeInteger(params.payableAmount)
  ) {
    return {
      availableInRegion: true,
      eligible: false,
      reason: "quote_unavailable",
      bounds,
    }
  }

  if (params.payableAmount < bounds.minAmount) {
    return {
      availableInRegion: true,
      eligible: false,
      reason: "below_min",
      bounds,
    }
  }

  if (params.payableAmount > bounds.maxAmount) {
    return {
      availableInRegion: true,
      eligible: false,
      reason: "above_max",
      bounds,
    }
  }

  return {
    availableInRegion: true,
    eligible: true,
    reason: null,
    bounds,
  }
}

export function resolveCheckoutPaymentSelection(params: {
  preferredMethod: CheckoutPaymentMethod | null
  sepEligible: boolean
  onlineEnabled: boolean
  walletEligible: boolean
}): {
  availableMethods: CheckoutPaymentMethod[]
  selectedMethod: CheckoutPaymentMethod | null
  shouldClearPreferred: boolean
} {
  const availableMethods: CheckoutPaymentMethod[] = [
    ...(params.sepEligible ? (["sep"] as const) : []),
    ...(params.onlineEnabled ? (["online"] as const) : []),
    ...(params.walletEligible ? (["wallet"] as const) : []),
  ]

  const selectedMethod =
    params.preferredMethod && availableMethods.includes(params.preferredMethod)
      ? params.preferredMethod
      : (availableMethods[0] ?? null)

  return {
    availableMethods,
    selectedMethod,
    shouldClearPreferred:
      params.preferredMethod === "sep" && !params.sepEligible,
  }
}
