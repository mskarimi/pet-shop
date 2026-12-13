"use client"

import { isCancelledError, useQuery } from "@tanstack/react-query"

import { useCustomerAuthState } from "@queries/customers"
import { queryKeys } from "@queries/keys"
import { runWithSessionEpoch } from "@queries/session-cache"
import { useIsSessionActiveForId } from "@queries/use-session-epoch"
import { retrieveOwnedPaymentResult } from "@lib/data/payment"

export const usePaymentResultQuery = (resultId?: string) => {
  const customer = useCustomerAuthState()
  const isSessionActive = useIsSessionActiveForId(resultId)
  const requiresCustomer = Boolean(resultId?.startsWith("ckad_"))

  return useQuery({
    queryKey: queryKeys.paymentResults.detail(resultId),
    queryFn: ({ client }) =>
      runWithSessionEpoch(client, () =>
        retrieveOwnedPaymentResult(resultId as string),
      ),
    enabled:
      Boolean(resultId) &&
      isSessionActive &&
      (!requiresCustomer || customer !== null),
    retry: (failureCount, error) => !isCancelledError(error) && failureCount < 1,
    refetchInterval: (query) => {
      if (!isSessionActive || (requiresCustomer && customer === null)) {
        return false
      }

      return query.state.data?.status === "pending" &&
        query.state.dataUpdateCount < 20
        ? 5_000
        : false
    },
  })
}
