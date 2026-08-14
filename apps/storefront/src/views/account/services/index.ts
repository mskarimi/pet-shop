"use server"

import { ApiError } from "@lib/api"
import { authService } from "@lib/api/services"
import {
  CACHE_TAGS,
  revalidateCacheTag,
  setAuthToken,
} from "@lib/data/cookies"
import { transferCart } from "@lib/data/customer"

import type {
  AccountOtpActionResult,
  AccountOtpErrorResponse,
  AccountOtpRequestInput,
  AccountOtpRequestResponse,
  AccountOtpVerifyInput,
  AccountOtpVerifyResponse,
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

export async function verifyAccountOtp(
  input: AccountOtpVerifyInput,
): Promise<AccountOtpActionResult<AccountOtpVerifyResponse>> {
  try {
    const response = await authService.verifyOtp(input)

    await setAuthToken(response.token)
    await revalidateCacheTag(CACHE_TAGS.customers)

    try {
      await transferCart()
    } catch {
      await revalidateCacheTag(CACHE_TAGS.carts)
    }

    return {
      data: {
        customer: response.customer,
        redirectTo: "/account",
      },
    }
  } catch (error) {
    return { error: toAccountOtpErrorResponse(error) }
  }
}
