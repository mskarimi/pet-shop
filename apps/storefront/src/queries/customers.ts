"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { queryKeys } from "./keys"
import { retrieveCustomer, signout } from "@lib/data/customer"

export const useCustomerQuery = () =>
  useQuery({
    queryKey: queryKeys.customers.me,
    queryFn: retrieveCustomer,
  })

export const useCustomerLogoutMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => signout(),
    retry: false,
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: queryKeys.customers.me })
      queryClient.setQueryData(queryKeys.customers.me, null)
    },
  })
}
