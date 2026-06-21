export type AccountOtpStep = "phone" | "otp"

export type AccountOtpRequestInput = {
  /** Customer mobile phone number. */
  phone: string
}

export type StoreRequestOtpResponse = {
  /** SuccessResponse.success from /store/auth/otp/request. */
  success: boolean
  /** Optional success message returned by the OTP request endpoint. */
  message?: string
}

export type AccountOtpRequestResponse = StoreRequestOtpResponse

export type AccountOtpActionResult<TResponse> =
  | { data: TResponse; error?: never }
  | { data?: never; error: AccountOtpErrorResponse }

export type AccountOtpVerifyInput = {
  /** Customer mobile phone number. */
  phone: string
  /** Six digit one-time password. */
  otp: string
}

export type AccountOtpCustomer = {
  id: string
  phone?: string | null
  email?: string | null
  has_account?: boolean
  metadata?: Record<string, unknown> | null
}

export type StoreVerifyOtpResponse = {
  /** Customer JWT created after a successful OTP verification. */
  token: string
  customer: AccountOtpCustomer
}

export type AccountOtpVerifyResponse = {
  customer: AccountOtpCustomer
  redirectTo: string
}

export type StoreOtpAuthErrorResponse = {
  /** OtpAuthErrorResponse.success is always false for OTP API errors. */
  success: false
  code: string
  message: string
}

export type AccountOtpErrorResponse = StoreOtpAuthErrorResponse & {
  /** HTTP status from the failed request; included by the storefront API client. */
  status: number
  details?: unknown
}
