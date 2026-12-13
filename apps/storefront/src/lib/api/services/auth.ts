import { apiPost, apiPostFromSameOrigin, type ApiRequestOptions } from "@lib/api"

export type OtpRequestInput = {
  phone: string
}

export type OtpRequestResponse = {
  success: boolean
  message?: string
}

export type OtpVerifyInput = {
  phone: string
  otp: string
}

export type OtpCustomer = {
  id: string
  phone?: string | null
  email?: string | null
  has_account?: boolean
  metadata?: Record<string, unknown> | null
}

export type OtpVerifyResponse = {
  token: string
  customer: OtpCustomer
}

export type OtpVerifySessionResponse = {
  customer: OtpCustomer
  redirectTo: string
}

export const authService = {
  requestOtp: (body: OtpRequestInput, config?: ApiRequestOptions) =>
    apiPost<OtpRequestResponse, OtpRequestInput>(
      "/store/auth/otp/request",
      body,
      config,
    ),
  verifyOtp: (body: OtpVerifyInput, config?: ApiRequestOptions) =>
    apiPost<OtpVerifyResponse, OtpVerifyInput>(
      "/store/auth/otp/verify",
      body,
      config,
    ),
  verifyOtpSession: (body: OtpVerifyInput, config?: ApiRequestOptions) =>
    apiPostFromSameOrigin<OtpVerifySessionResponse, OtpVerifyInput>(
      "/api/app/auth/otp/verify",
      body,
      config,
    ),
}
