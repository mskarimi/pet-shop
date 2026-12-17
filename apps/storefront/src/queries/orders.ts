"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { orderService, OrderListParams } from "@lib/api/services/orders"
import { ApiError } from "@lib/api"
import { cancelOrderToWallet, retrieveCancellationEligibility } from "@lib/data/orders"
import { useTranslate } from "@lib/i18n/client"
import { toast } from "sonner"

import { queryKeys } from "./keys"
import { ordersQueryOptions } from "./order-options"
import {
  getSessionCacheEpoch,
  isCurrentSessionCacheEpoch,
  runWithSessionEpoch,
} from "./session-cache"

export const useOrdersQuery = (params?: OrderListParams) =>
  useQuery(ordersQueryOptions(params))

export const useOrderQuery = (id?: string | null) =>
  useQuery({
    queryKey: queryKeys.orders.detail(id ?? ""),
    queryFn: ({ client, signal }) =>
      runWithSessionEpoch(client, () => {
        if (!id) {
          throw new Error("Order id is required")
        }

        return orderService.retrieve(id, undefined, { signal })
      }),
    enabled: Boolean(id),
  })

export const useCancellationEligibility = (orderId: string) =>
  useQuery({
    queryKey: queryKeys.orders.cancellationEligibility(orderId),
    queryFn: ({ client }) =>
      runWithSessionEpoch(client, () => retrieveCancellationEligibility(orderId)),
  })

const getCancelOrderErrorMessage = (
  error: unknown,
  t: ReturnType<typeof useTranslate>["t"],
) => {
  const fallback = t("orders.cancel.error")

  if (error instanceof ApiError) {
    return error.message || fallback
  }

  if (error instanceof Error) {
    return error.message || fallback
  }

  if (error && typeof error === "object") {
    const payload = error as { message?: unknown; error?: unknown }

    if (typeof payload.message === "string" && payload.message) {
      return payload.message
    }

    if (typeof payload.error === "string" && payload.error) {
      return payload.error
    }
  }

  return fallback
}

const getCancelOrderSuccessMessage = (
  data: unknown,
  t: ReturnType<typeof useTranslate>["t"],
) => {
  if (data && typeof data === "object") {
    const payload = data as { message?: unknown }

    if (typeof payload.message === "string" && payload.message) {
      return payload.message
    }
  }

  return t("orders.cancel.success")
}

export const useCancelOrderToWallet = () => {
  const queryClient = useQueryClient()
  const { t } = useTranslate("common")

  return useMutation({
    mutationFn: (orderId: string) => cancelOrderToWallet(orderId),
    onMutate: () => ({ sessionEpoch: getSessionCacheEpoch(queryClient) }),
    onSuccess: async (data, orderId, context) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
        return
      }

      toast.success(getCancelOrderSuccessMessage(data, t))
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.orders.all }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.orders.detail(orderId),
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.me }),
        queryClient.invalidateQueries({ queryKey: queryKeys.wallet.me }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.wallet.storeCreditAccounts,
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.wallet.topUpsAll }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.wallet.transactionsAll,
        }),
      ])
    },
    onError: (error, orderId, context) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
        return
      }

      void queryClient.invalidateQueries({
        queryKey: queryKeys.orders.cancellationEligibility(orderId),
      })
      toast.error(getCancelOrderErrorMessage(error, t))
    },
  })
}
