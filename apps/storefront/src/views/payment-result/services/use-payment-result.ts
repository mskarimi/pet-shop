"use client"

import { isCancelledError, useQuery } from "@tanstack/react-query"

import { isAuthenticatedCustomer, useCustomerAuthState } from "@queries/customers"
import { queryKeys } from "@queries/keys"
import { runWithSessionEpoch } from "@queries/session-cache"
import { useIsSessionActiveForId } from "@queries/use-session-epoch"
import { retrieveOwnedPaymentResult } from "@lib/data/payment"

export const usePaymentResultQuery = (
  resultId?: string,
  options?: { enabled?: boolean },
) => {
  const customer = useCustomerAuthState()
  const isSessionActive = useIsSessionActiveForId(resultId)
  const requiresCustomer = Boolean(resultId?.startsWith("ckad_"))
  const isAuthenticated = isAuthenticatedCustomer(customer)
  const isEnabled = options?.enabled ?? true

  return useQuery({
    queryKey: queryKeys.paymentResults.detail(resultId),
    queryFn: ({ client }) =>
      runWithSessionEpoch(client, () =>
        retrieveOwnedPaymentResult(resultId as string),
      ),
    enabled:
      isEnabled &&
      Boolean(resultId) &&
      isSessionActive &&
      (!requiresCustomer || isAuthenticated),
    retry: (failureCount, error) => !isCancelledError(error) && failureCount < 1,
    refetchInterval: (query) => {
      if (
        !isEnabled ||
        !isSessionActive ||
        (requiresCustomer && !isAuthenticated)
      ) {
        return false
      }

      return query.state.data?.status === "pending" &&
        query.state.dataUpdateCount < 20
        ? 5_000
        : false
    },
  })
}
