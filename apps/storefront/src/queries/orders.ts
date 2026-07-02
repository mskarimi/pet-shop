"use client"

import { useQuery } from "@tanstack/react-query"
import { orderService, OrderListParams } from "@services/orders"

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
