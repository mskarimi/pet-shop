import type {
  OtpCustomer,
  OtpRequestInput,
  OtpRequestResponse,
  OtpVerifyInput,
} from "@lib/api/services/auth"

export type AccountOtpStep = "phone" | "otp"

export type AccountOtpRequestInput = OtpRequestInput
export type AccountOtpRequestResponse = OtpRequestResponse

export type AccountOtpActionResult<TResponse> =
  | { data: TResponse; error?: never }
  | { data?: never; error: AccountOtpErrorResponse }

export type AccountOtpVerifyInput = OtpVerifyInput
export type AccountOtpCustomer = OtpCustomer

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
}
