import { ApiError } from "@lib/api/errors"
import type {
  OtpVerifyInput,
  OtpVerifyResponse,
  OtpVerifySessionResponse,
} from "@lib/api/services/auth"

export const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const

export const DEFAULT_POST_LOGIN_REDIRECT = "/account/profile"

const DEFAULT_ERROR_CODE = "UNKNOWN_OTP_ERROR"
const DEFAULT_ERROR_STATUS = 500

export type OtpVerifySessionErrorBody = {
  success: false
  code: string
  message: string
}

export type OtpVerifySessionResult = {
  status: number
  body: OtpVerifySessionResponse | OtpVerifySessionErrorBody
  headers: typeof PRIVATE_NO_STORE_HEADERS
}

type ResolveOtpVerifySessionParams = {
  body: unknown
  verifyOtp: (input: OtpVerifyInput) => Promise<OtpVerifyResponse>
  setAuthToken: (token: string) => Promise<void>
  transferCart: () => Promise<void>
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const createErrorResult = (
  status: number,
  code: string,
): OtpVerifySessionResult => ({
  status,
  body: {
    success: false,
    code,
    message: "",
  },
  headers: PRIVATE_NO_STORE_HEADERS,
})

/**
 * Verifies an OTP on the server, establishes the session cookie, and transfers
 * any guest cart without triggering a Next.js Server Action re-render.
 */
export const resolveOtpVerifySession = async ({
  body,
  verifyOtp,
  setAuthToken,
  transferCart,
}: ResolveOtpVerifySessionParams): Promise<OtpVerifySessionResult> => {
  const payload = isPlainObject(body) ? body : {}
  const phone = payload.phone
  const otp = payload.otp

  if (typeof phone !== "string" || phone.trim().length === 0) {
    return createErrorResult(400, "OTP_PHONE_REQUIRED")
  }

  if (typeof otp !== "string" || otp.trim().length === 0) {
    return createErrorResult(400, "OTP_CODE_REQUIRED")
  }

  try {
    const response = await verifyOtp({ phone, otp })

    if (
      !response ||
      typeof response.token !== "string" ||
      response.token.trim().length === 0 ||
      !response.customer?.id
    ) {
      return createErrorResult(DEFAULT_ERROR_STATUS, DEFAULT_ERROR_CODE)
    }

    await setAuthToken(response.token)

    try {
      await transferCart()
    } catch {
      // Preserve authentication even if guest cart transfer fails.
    }

    return {
      status: 200,
      body: {
        customer: response.customer,
        redirectTo: DEFAULT_POST_LOGIN_REDIRECT,
      },
      headers: PRIVATE_NO_STORE_HEADERS,
    }
  } catch (error) {
    if (error instanceof ApiError) {
      const status =
        typeof error.status === "number" &&
        error.status >= 400 &&
        error.status <= 599
          ? error.status
          : DEFAULT_ERROR_STATUS

      return createErrorResult(status, error.code ?? DEFAULT_ERROR_CODE)
    }

    return createErrorResult(DEFAULT_ERROR_STATUS, DEFAULT_ERROR_CODE)
  }
}
