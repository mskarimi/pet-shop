"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"

import { authService } from "@lib/api/services/auth"
import { queryKeys } from "@queries/keys"

import { requestAccountOtp } from "../services"
import type {
  AccountOtpActionResult,
  AccountOtpErrorResponse,
  AccountOtpVerifyInput,
} from "../types"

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
    mutationFn: async (input: AccountOtpVerifyInput) => {
      const response = await authService.verifyOtpSession(input)

      if (!response?.customer?.id) {
        throw createAccountOtpMutationError({
          success: false,
          code: "UNKNOWN_OTP_ERROR",
          message: "",
          status: 500,
        })
      }

      return response
    },
    retry: false,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.me }),
        queryClient.invalidateQueries({ queryKey: queryKeys.carts.all }),
      ])
    },
  })
}
