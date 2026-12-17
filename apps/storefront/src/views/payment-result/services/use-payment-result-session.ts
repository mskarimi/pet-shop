"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"

import { isAuthenticatedCustomer, useCustomerQuery } from "@queries/customers"
import { queryKeys } from "@queries/keys"
import { isCurrentSessionCacheEpoch } from "@queries/session-cache"
import {
  useIsSessionActiveForId,
  useSessionCacheEpoch,
} from "@queries/use-session-epoch"

export type PaymentResultSessionStatus =
  | "not_required"
  | "checking"
  | "authenticated"
  | "unauthenticated"
  | "error"

type UsePaymentResultSessionRecoveryParams = {
  requiresAuth: boolean
  targetId?: string
}

/**
 * Coordinates one bounded same-origin customer session recheck for protected
 * payment-result views while honoring session epoch invalidations.
 */
export const usePaymentResultSessionRecovery = ({
  requiresAuth,
  targetId,
}: UsePaymentResultSessionRecoveryParams) => {
  const queryClient = useQueryClient()
  const sessionEpoch = useSessionCacheEpoch()
  const isSessionActive = useIsSessionActiveForId(
    requiresAuth ? targetId : undefined,
  )
  const customerQuery = useCustomerQuery()
  const { refetch } = customerQuery

  const recheckKey =
    requiresAuth && targetId && isSessionActive
      ? `${sessionEpoch}:${targetId}`
      : null

  const [pendingRecheckKey, setPendingRecheckKey] = useState<string | null>(
    () =>
      recheckKey && queryClient.getQueryData(queryKeys.customers.me) === null
        ? recheckKey
        : null,
  )
  const startedRecheckKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!recheckKey) {
      return
    }

    if (startedRecheckKeyRef.current === recheckKey) {
      return
    }

    const cachedCustomer = queryClient.getQueryData(queryKeys.customers.me)
    if (cachedCustomer !== null) {
      startedRecheckKeyRef.current = recheckKey
      return
    }

    startedRecheckKeyRef.current = recheckKey
    setPendingRecheckKey(recheckKey)
    const capturedEpoch = sessionEpoch

    void refetch({ cancelRefetch: false }).finally(() => {
      if (isCurrentSessionCacheEpoch(queryClient, capturedEpoch)) {
        setPendingRecheckKey((current) =>
          current === recheckKey ? null : current,
        )
      }
    })
  }, [queryClient, recheckKey, refetch, sessionEpoch])

  const retry = useCallback(() => {
    if (!requiresAuth || !isSessionActive) {
      return
    }

    void refetch()
  }, [isSessionActive, refetch, requiresAuth])

  let status: PaymentResultSessionStatus
  if (!requiresAuth) {
    status = "not_required"
  } else if (!isSessionActive) {
    status = "unauthenticated"
  } else if (isAuthenticatedCustomer(customerQuery.data)) {
    status = "authenticated"
  } else if (
    (recheckKey !== null && pendingRecheckKey === recheckKey) ||
    customerQuery.isPending
  ) {
    status = "checking"
  } else if (customerQuery.isError) {
    status = "error"
  } else {
    status = "unauthenticated"
  }

  return {
    status,
    isAuthenticated: status === "authenticated",
    isRetrying: customerQuery.isFetching,
    retry,
  }
}
