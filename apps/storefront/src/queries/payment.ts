"use client"

import { useQuery } from "@tanstack/react-query"
import { paymentService } from "@services/payment"

import { queryKeys } from "./keys"

export const usePaymentProvidersQuery = (regionId: string) =>
  useQuery({
    queryKey: queryKeys.paymentProviders.list(regionId),
    queryFn: () => paymentService.listPaymentProviders(regionId),
    enabled: Boolean(regionId),
  })
