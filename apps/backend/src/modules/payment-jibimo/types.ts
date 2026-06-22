export type JibimoPaymentStatus = "success" | "failed" | "canceled" | "expired" | "pending"

export type JibimoRequestPaymentInput = {
  amount: number
  currencyCode: string
  callbackUrl: string
  description?: string
  customerPhone?: string
  customerEmail?: string
  orderNumber?: string
  cartId?: string
  paymentSessionId?: string
}

export type JibimoRequestPaymentResult = {
  trx: string
  link: string
  rawResponse?: unknown
}

export type JibimoVerifyPaymentInput = {
  trx: string
  amount: number
  mockStatus?: JibimoPaymentStatus
  alreadyVerified?: boolean
}

export type JibimoVerifyPaymentResult = {
  success: boolean
  stateCode: number
  status: JibimoPaymentStatus
  referenceId?: string
  trackingId?: string
  traceNumber?: string
  rrn?: string
  rawResponse?: unknown
}

export interface JibimoClient {
  requestPayment(input: JibimoRequestPaymentInput): Promise<JibimoRequestPaymentResult>
  verifyPayment(input: JibimoVerifyPaymentInput): Promise<JibimoVerifyPaymentResult>
}

export type JibimoProviderOptions = {
  mode?: "mock" | "real"
  mockEnabled?: boolean
  backendPublicUrl?: string
  redirectMethod?: "GET"
}
