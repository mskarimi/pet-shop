"use client"

import { useQuery } from "@tanstack/react-query"

import { queryKeys } from "@queries/keys"
import { retrieveOwnedPaymentResult } from "@lib/data/payment"

export const usePaymentResultQuery = (resultId?: string) =>
  useQuery({
    queryKey: queryKeys.paymentResults.detail(resultId),
    queryFn: () => retrieveOwnedPaymentResult(resultId as string),
    enabled: Boolean(resultId),
    retry: 1,
    refetchInterval: (query) => query.state.data?.status === "pending" && query.state.dataUpdateCount < 20 ? 5_000 : false,
  })
