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

import { isAuthenticatedCustomer, useCustomerAuthState } from "./customers"
import { queryKeys } from "./keys"
import {
  getSessionCacheEpoch,
  isCurrentSessionCacheEpoch,
  runWithSessionEpoch,
} from "./session-cache"
import { useIsSessionActiveForId } from "./use-session-epoch"
import { walletQueryOptions } from "./wallet-options"

const WALLET_LIST_PAGE_SIZE = 10
export const WALLET_TOP_UP_POLL_LIMIT = 20
const WALLET_TOP_UP_POLL_INTERVAL_MS = 3_000

export const useStoreCreditAccountsQuery = () => useQuery(walletQueryOptions())

export const useCustomerWalletQuery = () =>
  useQuery({
    queryKey: queryKeys.wallet.me,
    queryFn: ({ client }) =>
      runWithSessionEpoch(client, () => retrieveCustomerWallet()),
  })

export const useWalletTopUpsQuery = (offset = 0) =>
  useQuery({
    queryKey: queryKeys.wallet.topUps({
      limit: WALLET_LIST_PAGE_SIZE,
      offset,
    }),
    queryFn: ({ client }) =>
      runWithSessionEpoch(client, () =>
        listWalletTopUps({
          limit: WALLET_LIST_PAGE_SIZE,
          offset,
        }),
      ),
    placeholderData: keepPreviousData,
  })

export const useWalletTransactionsQuery = (offset = 0) =>
  useQuery({
    queryKey: queryKeys.wallet.transactions({
      limit: WALLET_LIST_PAGE_SIZE,
      offset,
    }),
    queryFn: ({ client }) =>
      runWithSessionEpoch(client, () =>
        listWalletTransactions({
          limit: WALLET_LIST_PAGE_SIZE,
          offset,
        }),
      ),
    placeholderData: keepPreviousData,
  })

export const useWalletTopUpStatusQuery = (
  id?: string | null,
  options?: { enabled?: boolean },
) => {
  const customer = useCustomerAuthState()
  const isSessionActive = useIsSessionActiveForId(id)
  const isAuthenticated = isAuthenticatedCustomer(customer)
  const isEnabled = options?.enabled ?? true

  return useQuery({
    queryKey: queryKeys.wallet.topUp(id ?? undefined),
    queryFn: ({ client }) =>
      runWithSessionEpoch(client, () => retrieveWalletTopUp(id ?? "")),
    enabled: isEnabled && Boolean(id) && isSessionActive && isAuthenticated,
    refetchInterval: (query) => {
      if (!isEnabled || !isSessionActive || !isAuthenticated) {
        return false
      }

      const status = query.state.data?.top_up.status
      const isPending = status === "pending" || status === "processing"
      return isPending && query.state.dataUpdateCount < WALLET_TOP_UP_POLL_LIMIT
        ? WALLET_TOP_UP_POLL_INTERVAL_MS
        : false
    },
  })
}

export const useInitiateWalletTopUpMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: WalletTopUpInitiateInput) => initiateWalletTopUp(input),
    onMutate: () => ({ sessionEpoch: getSessionCacheEpoch(queryClient) }),
    onSuccess: (data, _variables, context) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
        return
      }

      if ("waitSeconds" in data || "sepIssuanceFailed" in data) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.wallet.topUpsAll,
        })
        return
      }

      void Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.wallet.topUpsAll }),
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
    onMutate: () => ({ sessionEpoch: getSessionCacheEpoch(queryClient) }),
    onSuccess: async (response, _variables, context) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
        return
      }

      if (response.status === "quote_changed") {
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
