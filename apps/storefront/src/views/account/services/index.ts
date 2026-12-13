"use server"

import { ApiError } from "@lib/api"
import { authService } from "@lib/api/services"

import type {
  AccountOtpActionResult,
  AccountOtpErrorResponse,
  AccountOtpRequestInput,
  AccountOtpRequestResponse,
} from "../types"

const DEFAULT_ERROR_CODE = "UNKNOWN_OTP_ERROR"
const DEFAULT_ERROR_STATUS = 500

const toAccountOtpErrorResponse = (error: unknown): AccountOtpErrorResponse => {
  if (error instanceof ApiError) {
    return {
      success: false,
      code: error.code ?? DEFAULT_ERROR_CODE,
      message: "",
      status: error.status ?? DEFAULT_ERROR_STATUS,
    }
  }

  if (error instanceof Error) {
    return {
      success: false,
      code: DEFAULT_ERROR_CODE,
      message: "",
      status: DEFAULT_ERROR_STATUS,
    }
  }

  return {
    success: false,
    code: DEFAULT_ERROR_CODE,
    message: "",
    status: DEFAULT_ERROR_STATUS,
  }
}

export async function requestAccountOtp(
  input: AccountOtpRequestInput,
): Promise<AccountOtpActionResult<AccountOtpRequestResponse>> {
  try {
    const response = await authService.requestOtp(input)

    return { data: response }
  } catch (error) {
    return { error: toAccountOtpErrorResponse(error) }
  }
}
