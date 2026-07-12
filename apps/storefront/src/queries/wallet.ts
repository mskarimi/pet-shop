"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

import {
  completeCartWithStoreCredit,
  initiateWalletTopUp,
  listWalletTransactions,
  listWalletTopUps,
  retrieveCustomerWallet,
  retrieveWalletTopUp,
} from "@lib/data/wallet"

import { queryKeys } from "./keys"
import { walletQueryOptions } from "./wallet-options"

const WALLET_TRANSACTIONS_PAGE_SIZE = 10

export const useStoreCreditAccountsQuery = () => useQuery(walletQueryOptions())

export const useCustomerWalletQuery = () =>
  useQuery({
    queryKey: queryKeys.wallet.me,
    queryFn: () => retrieveCustomerWallet(),
  })

export const useWalletTopUpsQuery = () =>
  useQuery({
    queryKey: queryKeys.wallet.topUps,
    queryFn: () => listWalletTopUps(),
  })

export const useWalletTransactionsQuery = (offset = 0) =>
  useQuery({
    queryKey: queryKeys.wallet.transactions({
      limit: WALLET_TRANSACTIONS_PAGE_SIZE,
      offset,
    }),
    queryFn: () =>
      listWalletTransactions({ limit: WALLET_TRANSACTIONS_PAGE_SIZE, offset }),
    placeholderData: keepPreviousData,
  })

export const useWalletTopUpStatusQuery = (id?: string | null) =>
  useQuery({
    queryKey: queryKeys.wallet.topUp(id ?? undefined),
    queryFn: () => retrieveWalletTopUp(id ?? ""),
    enabled: Boolean(id),
  })

export const useInitiateWalletTopUpMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (amount: number) => initiateWalletTopUp(amount),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.wallet.topUps }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.wallet.transactionsAll,
        }),
      ])
    },
  })
}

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
          queryKey: queryKeys.wallet.transactionsAll,
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.wallet.storeCreditAccounts,
        }),
      ])
    },
  })
}
