export const paymentProviderMode = (): string =>
  process.env.PAYMENT_PROVIDER_MODE || process.env.JIBIMO_PROVIDER_MODE || "mock"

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
