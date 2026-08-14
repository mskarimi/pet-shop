"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { HttpTypes } from "@medusajs/types"
import { useSyncExternalStore } from "react"

import { queryKeys } from "./keys"
import { customerService } from "@lib/api/services/customers"
import { signout } from "@lib/data/customer"

const retrieveCustomerForClient = ({ signal }: { signal: AbortSignal }) =>
  customerService
    .retrieveMeFromBridge({ signal })
    .then(({ customer }) => customer)
    .catch(() => null)

let logoutPromise: Promise<void> | null = null

const signoutOnce = () => {
  if (!logoutPromise) {
    logoutPromise = signout().finally(() => {
      logoutPromise = null
    })
  }

  return logoutPromise
}

export const useCustomerQuery = () =>
  useQuery({
    queryKey: queryKeys.customers.me,
    queryFn: retrieveCustomerForClient,
  })

export const useCustomerAuthState = () => {
  const queryClient = useQueryClient()

  useCustomerQuery()

  return useSyncExternalStore(
    (onStoreChange) => queryClient.getQueryCache().subscribe(onStoreChange),
    () =>
      queryClient.getQueryData<HttpTypes.StoreCustomer | null>(
        queryKeys.customers.me,
      ),
    () => undefined,
  )
}

export const useCustomerLogoutMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: signoutOnce,
    retry: false,
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: queryKeys.customers.me })
      queryClient.setQueryData(queryKeys.customers.me, null)
    },
  })
}
