"use client"

import { useQuery } from "@tanstack/react-query"

import { queryKeys } from "@queries/keys"
import { paymentService } from "@lib/api/services/payment"

export const usePaymentResultQuery = (resultId?: string) =>
  useQuery({
    queryKey: queryKeys.paymentResults.detail(resultId),
    queryFn: () => paymentService.retrievePaymentResult(resultId as string),
    enabled: Boolean(resultId),
    retry: 1,
  })
