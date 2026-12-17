"use client"

import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

import { customerService } from "@lib/api/services/customers"
import { signout } from "@lib/data/customer"

import { queryKeys } from "./keys"
import {
  classifyCustomerBridgeAuthState,
  executeCustomerLogout,
  fetchCustomerSessionWithEpoch,
  isAuthenticatedCustomer,
} from "./session-cache"

export { isAuthenticatedCustomer }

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
    retry: false,
    queryFn: ({ client, signal }) =>
      fetchCustomerSessionWithEpoch({
        queryClient: client,
        retrieveMeFromBridge: () => customerService.retrieveMeFromBridge({ signal }),
        signal,
      }),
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
