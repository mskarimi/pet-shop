"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import {
  applyWalletToCart,
  removeWalletFromCart,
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

export const useApplyWalletToCartMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ cartId, amount }: { cartId: string; amount?: number }) =>
      applyWalletToCart(
        cartId,
        typeof amount === "number" ? { amount } : {},
      ),
    onSuccess: async (response) => {
      queryClient.setQueryData(queryKeys.carts.current, response.cart)
      queryClient.setQueryData(queryKeys.wallet.me, { wallet: response.wallet })

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.carts.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.wallet.me }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.wallet.storeCreditAccounts,
        }),
      ])
    },
  })
}

export const useRemoveWalletFromCartMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (cartId: string) => removeWalletFromCart(cartId),
    onSuccess: async (response) => {
      queryClient.setQueryData(queryKeys.carts.current, response.cart)
      queryClient.setQueryData(queryKeys.wallet.me, { wallet: response.wallet })

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.carts.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.wallet.me }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.wallet.storeCreditAccounts,
        }),
      ])
    },
  })
}
