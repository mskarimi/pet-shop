"use server"

import { apiPost, ApiError } from "@lib/api"
import { CACHE_TAGS, revalidateCacheTag, setAuthToken } from "@lib/data/cookies"
import { transferCart } from "@lib/data/customer"

import {
  ACCOUNT_OTP_REQUEST_ENDPOINT,
  ACCOUNT_OTP_VERIFY_ENDPOINT,
} from "../constants"
import type {
  AccountOtpActionResult,
  AccountOtpErrorResponse,
  AccountOtpRequestInput,
  AccountOtpRequestResponse,
  AccountOtpVerifyInput,
  AccountOtpVerifyResponse,
  StoreRequestOtpResponse,
  StoreVerifyOtpResponse,
} from "../types"

const DEFAULT_ERROR_CODE = "UNKNOWN_OTP_ERROR"
const DEFAULT_ERROR_STATUS = 500

const toAccountOtpErrorResponse = (error: unknown): AccountOtpErrorResponse => {
  if (error instanceof ApiError) {
    return {
      success: false,
      code: error.code ?? DEFAULT_ERROR_CODE,
      message: error.message,
      status: error.status ?? DEFAULT_ERROR_STATUS,
      details: error.details,
    }
  }

  if (error instanceof Error) {
    return {
      success: false,
      code: DEFAULT_ERROR_CODE,
      message: error.message,
      status: DEFAULT_ERROR_STATUS,
    }
  }

  return {
    success: false,
    code: DEFAULT_ERROR_CODE,
    message: "An unknown account OTP error occurred",
    status: DEFAULT_ERROR_STATUS,
    details: error,
  }
}

export async function requestAccountOtp(
  input: AccountOtpRequestInput,
): Promise<AccountOtpActionResult<AccountOtpRequestResponse>> {
  try {
    const response = await apiPost<
      StoreRequestOtpResponse,
      AccountOtpRequestInput
    >(ACCOUNT_OTP_REQUEST_ENDPOINT, input)

    return { data: response }
  } catch (error) {
    return { error: toAccountOtpErrorResponse(error) }
  }
}

export async function verifyAccountOtp(
  input: AccountOtpVerifyInput,
): Promise<AccountOtpActionResult<AccountOtpVerifyResponse>> {
  try {
    const response = await apiPost<
      StoreVerifyOtpResponse,
      AccountOtpVerifyInput
    >(ACCOUNT_OTP_VERIFY_ENDPOINT, input)

    await setAuthToken(response.token)
    await revalidateCacheTag(CACHE_TAGS.customers)

    await transferCart()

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
