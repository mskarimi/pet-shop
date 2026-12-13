"use client"

import {
  isCancelledError,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

import { ApiError } from "@lib/api"
import { customerService } from "@lib/api/services/customers"
import { signout } from "@lib/data/customer"

import { queryKeys } from "./keys"
import {
  classifyCustomerBridgeAuthState,
  executeCustomerLogout,
  runWithSessionEpoch,
} from "./session-cache"

let logoutPromise: Promise<void> | null = null

const signoutOnce = () => {
  if (!logoutPromise) {
    logoutPromise = signout().finally(() => {
      logoutPromise = null
    })
  }

  return logoutPromise
}

const checkLogoutAuthState = () =>
  classifyCustomerBridgeAuthState(() => customerService.retrieveMeFromBridge())

export const useCustomerQuery = () =>
  useQuery({
    queryKey: queryKeys.customers.me,
    queryFn: ({ client, signal }) =>
      runWithSessionEpoch(client, () =>
        customerService
          .retrieveMeFromBridge({ signal })
          .then(({ customer }) => customer)
          .catch((error) => {
            if (isCancelledError(error) || signal.aborted) {
              throw error
            }

            if (error instanceof ApiError && error.status === 401) {
              return null
            }

            if (client.getQueryData(queryKeys.customers.me)) {
              throw error
            }

            return null
          }),
      ),
  })

export const useCustomerAuthState = () => {
  return useCustomerQuery().data
}

export const useCustomerLogoutMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () =>
      executeCustomerLogout({
        queryClient,
        signoutFn: signoutOnce,
        checkAuthState: checkLogoutAuthState,
      }),
    retry: false,
  })
}
