"use client"

import type { QueryClient } from "@tanstack/react-query"

import { queryKeys } from "./keys"

export const clearActiveCartQueryState = async (queryClient: QueryClient) => {
  await queryClient.cancelQueries({ queryKey: queryKeys.carts.all })
  queryClient.removeQueries({ queryKey: queryKeys.carts.all })
  queryClient.removeQueries({ queryKey: ["fulfillment"] })
  queryClient.setQueryData(queryKeys.carts.current, null)

  await queryClient.invalidateQueries({ queryKey: queryKeys.orders.all })
}
