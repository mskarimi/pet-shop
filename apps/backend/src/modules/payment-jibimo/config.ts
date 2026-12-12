const readEnv = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

export const paymentProviderMode = (): string =>
  readEnv(process.env.PAYMENT_PROVIDER_MODE) ??
  readEnv(process.env.JIBIMO_PROVIDER_MODE) ??
  "mock"

export const resolveMedusaPaymentProviderMode = (
  nodeEnv = process.env.NODE_ENV || "development",
): string => {
  const mode = paymentProviderMode()
  if (nodeEnv === "production" && mode === "mock") {
    throw new Error("PAYMENT_PROVIDER_MODE=mock is not allowed in production")
  }
  return mode
}

export const isMockPaymentEnabled = (): boolean =>
  process.env.NODE_ENV !== "production" &&
  process.env.JIBIMO_MOCK_ENABLED !== "false" &&
  paymentProviderMode() === "mock"

export const isMockWalletTopUpEnabled = (): boolean =>
  (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") &&
  isMockPaymentEnabled()

export const assertOnlinePaymentEnabled = (): void => {
  if (paymentProviderMode() === "disabled") {
    const error = new Error("ONLINE_PAYMENT_UNAVAILABLE")
    error.name = "OnlinePaymentUnavailableError"
    throw error
  }
}
