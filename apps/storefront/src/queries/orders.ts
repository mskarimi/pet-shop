"use client"

import { useQuery } from "@tanstack/react-query"
import { orderService, OrderListParams } from "@services/orders"

import { queryKeys } from "./keys"

export const useOrdersQuery = (params?: OrderListParams) =>
  useQuery({
    queryKey: queryKeys.orders.list(params),
    queryFn: () => orderService.list(params),
  })

export const useOrderQuery = (id: string) =>
  useQuery({
    queryKey: queryKeys.orders.detail(id),
    queryFn: () => orderService.retrieve(id),
    enabled: Boolean(id),
  })
