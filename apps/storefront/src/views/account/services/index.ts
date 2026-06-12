"use server"

import { apiPost } from "@lib/api"
import { getCacheTag, setAuthToken } from "@lib/data/cookies"
import { transferCart } from "@lib/data/customer"
import { revalidateTag } from "next/cache"

import {
  ACCOUNT_OTP_REQUEST_ENDPOINT,
  ACCOUNT_OTP_VERIFY_ENDPOINT,
} from "../constants"
import type {
  AccountOtpRequestInput,
  AccountOtpRequestResponse,
  AccountOtpVerifyInput,
  AccountOtpVerifyResponse,
  StoreRequestOtpResponse,
  StoreVerifyOtpResponse,
} from "../types"

export async function requestAccountOtp(
  input: AccountOtpRequestInput,
): Promise<AccountOtpRequestResponse> {
  return apiPost<StoreRequestOtpResponse, AccountOtpRequestInput>(
    ACCOUNT_OTP_REQUEST_ENDPOINT,
    input,
  )
}

export async function verifyAccountOtp(
  input: AccountOtpVerifyInput,
): Promise<AccountOtpVerifyResponse> {
  const response = await apiPost<StoreVerifyOtpResponse, AccountOtpVerifyInput>(
    ACCOUNT_OTP_VERIFY_ENDPOINT,
    input,
  )

  await setAuthToken(response.token)

  const customerCacheTag = await getCacheTag("customers")
  revalidateTag(customerCacheTag, "max")

  await transferCart()

  return {
    customer: response.customer,
    redirectTo: "/account",
  }
}
