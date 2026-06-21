"use client"

import { useMutation } from "@tanstack/react-query"

import { requestAccountOtp, verifyAccountOtp } from "../services"
import type { AccountOtpActionResult, AccountOtpErrorResponse } from "../types"

type AccountOtpMutationError = Error & AccountOtpErrorResponse

const createAccountOtpMutationError = (
  errorResponse: AccountOtpErrorResponse,
): AccountOtpMutationError => {
  const error = new Error(errorResponse.message) as AccountOtpMutationError

  error.success = errorResponse.success
  error.status = errorResponse.status
  error.code = errorResponse.code
  error.details = errorResponse.details

  return error
}

const unwrapAccountOtpActionResult = <TResponse>(
  result: AccountOtpActionResult<TResponse>,
): TResponse => {
  if (result.error) {
    throw createAccountOtpMutationError(result.error)
  }

  return result.data
}

export const useRequestAccountOtpMutation = () =>
  useMutation({
    mutationFn: async (...args: Parameters<typeof requestAccountOtp>) =>
      unwrapAccountOtpActionResult(await requestAccountOtp(...args)),
  })

export const useVerifyAccountOtpMutation = () =>
  useMutation({
    mutationFn: async (...args: Parameters<typeof verifyAccountOtp>) =>
      unwrapAccountOtpActionResult(await verifyAccountOtp(...args)),
  })
