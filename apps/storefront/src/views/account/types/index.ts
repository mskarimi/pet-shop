export type AccountOtpStep = "phone" | "otp"

export type AccountOtpRequestInput = {
  /** Customer mobile phone number. */
  phone: string
}

export type StoreRequestOtpResponse = {
  /** SuccessResponse from /store/auth/otp/request. */
  success: boolean
}

export type AccountOtpRequestResponse = StoreRequestOtpResponse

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

export type AccountOtpErrorResponse = {
  message: string
  type?: string
  code?: string
  [key: string]: unknown
}
