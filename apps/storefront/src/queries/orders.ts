"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { orderService, OrderListParams } from "@lib/api/services/orders"
import { ApiError } from "@lib/api"
import { useTranslate } from "@lib/i18n/client"
import { toast } from "sonner"

import { queryKeys } from "./keys"
import { ordersQueryOptions } from "./order-options"

export const useOrdersQuery = (params?: OrderListParams) =>
  useQuery(ordersQueryOptions(params))

export const useOrderQuery = (id?: string | null) =>
  useQuery({
    queryKey: queryKeys.orders.detail(id ?? ""),
    queryFn: () => {
      if (!id) {
        throw new Error("Order id is required")
      }

      return orderService.retrieve(id)
    },
    enabled: Boolean(id),
  })

const getCancelOrderErrorMessage = (
  error: unknown,
  t: ReturnType<typeof useTranslate>["t"],
) => {
  const fallback = t("orders.cancel.error")

  if (!(error instanceof ApiError)) {
    return error instanceof Error && error.message ? error.message : fallback
  }

  const code = error.code?.toLowerCase() ?? ""
  const message = error.message.toLowerCase()

  if (
    error.status === 404 ||
    code.includes("not_found") ||
    message.includes("not found")
  ) {
    return t("orders.cancel.orderNotFound")
  }

  if (
    error.status === 401 ||
    error.status === 403 ||
    code.includes("not_allowed") ||
    code.includes("unauthorized")
  ) {
    return t("orders.cancel.orderNotAllowed")
  }

  if (
    message.includes("already canceled") ||
    code.includes("already_canceled")
  ) {
    return t("orders.cancel.orderAlreadyCanceled")
  }

  if (
    message.includes("already refunded") ||
    code.includes("already_refunded")
  ) {
    return t("orders.cancel.orderAlreadyRefundedToWallet")
  }

  if (
    message.includes("fulfilled") ||
    message.includes("shipped") ||
    code.includes("fulfilled") ||
    code.includes("shipped")
  ) {
    return t("orders.cancel.orderAlreadyShipped")
  }

  if (
    message.includes("unpaid") ||
    message.includes("payment") ||
    code.includes("unpaid")
  ) {
    return t("orders.cancel.orderPaymentIncomplete")
  }

  if (
    message.includes("zero") ||
    message.includes("refundable") ||
    code.includes("no_refundable")
  ) {
    return t("orders.cancel.orderNoRefundableAmount")
  }

  return error.message || fallback
}

export const useCancelOrderToWallet = () => {
  const queryClient = useQueryClient()
  const { t } = useTranslate("common")

  return useMutation({
    mutationFn: (orderId: string) => orderService.cancelToWallet(orderId),
    onSuccess: async (_data, orderId) => {
      toast.success(t("orders.cancel.success"))
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.orders.all }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.orders.detail(orderId),
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.me }),
        queryClient.invalidateQueries({ queryKey: queryKeys.carts.all }),
      ])
    },
    onError: (error) => {
      toast.error(getCancelOrderErrorMessage(error, t))
    },
  })
}
