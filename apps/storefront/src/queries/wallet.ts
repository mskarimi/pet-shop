"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

import type { WalletTopUpInitiateInput } from "@lib/api/services/wallet"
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
export const WALLET_TOP_UP_POLL_LIMIT = 20
const WALLET_TOP_UP_POLL_INTERVAL_MS = 3_000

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
    refetchInterval: (query) => {
      const status = query.state.data?.top_up.status
      const isPending = status === "pending" || status === "processing"
      return isPending && query.state.dataUpdateCount < WALLET_TOP_UP_POLL_LIMIT
        ? WALLET_TOP_UP_POLL_INTERVAL_MS
        : false
    },
  })

export const useInitiateWalletTopUpMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: WalletTopUpInitiateInput) => initiateWalletTopUp(input),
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
    mutationFn: (input: {
      cartId: string
      quoteRevision: string
      fields?: string
    }) => completeCartWithStoreCredit(input),
    onSuccess: async (response) => {
      if (response.status === "quote_changed") {
        queryClient.setQueryData(queryKeys.carts.current, response.conflict.cart)
        return
      }

      queryClient.setQueryData(queryKeys.wallet.me, {
        wallet: response.data.wallet,
      })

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
