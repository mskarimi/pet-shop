"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import {
  completeCartWithStoreCredit,
  retrieveCustomerWallet,
} from "@lib/data/wallet"

import { queryKeys } from "./keys"
import { walletQueryOptions } from "./wallet-options"

export const useStoreCreditAccountsQuery = () => useQuery(walletQueryOptions())

export const useCustomerWalletQuery = () =>
  useQuery({
    queryKey: queryKeys.wallet.me,
    queryFn: () => retrieveCustomerWallet(),
  })

export const useCompleteCartWithStoreCreditMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (cartId: string) => completeCartWithStoreCredit(cartId),
    onSuccess: async (response) => {
      queryClient.setQueryData(queryKeys.wallet.me, { wallet: response.wallet })

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.carts.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.me }),
        queryClient.invalidateQueries({ queryKey: queryKeys.orders.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.wallet.me }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.wallet.storeCreditAccounts,
        }),
      ])
    },
  })
}
