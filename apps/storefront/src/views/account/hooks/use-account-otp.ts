"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"

import { queryKeys } from "@queries/keys"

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
    retry: false,
  })

export const useVerifyAccountOtpMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (...args: Parameters<typeof verifyAccountOtp>) =>
      unwrapAccountOtpActionResult(await verifyAccountOtp(...args)),
    retry: false,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.me }),
        queryClient.invalidateQueries({ queryKey: queryKeys.carts.all }),
      ])
    },
  })
}
