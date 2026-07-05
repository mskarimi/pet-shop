export type JibimoGatewayMode = "mock" | "real"

export type GatewayVerificationResult = {
  success: boolean
  gateway: "jibimo"
  mode: JibimoGatewayMode
  transactionId: string
  providerReference?: string
  reference?: string
  amount: number
  currencyCode: string
  cartId: string
  customerId?: string
  paymentCollectionId?: string
  paymentSessionId?: string
  raw?: unknown
  failureReason?: string
}

export type JibimoCompletionResult = {
  orderId: string | null
  order: unknown | null
  alreadyCompleted: boolean
}
