"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { paymentService } from "@lib/api/services/payment"

import { queryKeys } from "./keys"
import {
  getSessionCacheEpoch,
  isCurrentSessionCacheEpoch,
} from "./session-cache"

export const usePaymentProvidersQuery = (regionId: string) =>
  useQuery({
    queryKey: queryKeys.paymentProviders.list(regionId),
    queryFn: () => paymentService.listPaymentProviders(regionId),
    enabled: Boolean(regionId),
  })

type CreatePaymentCollectionMutationVariables = {
  cartId: string
}

export const useCreatePaymentCollectionMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ cartId }: CreatePaymentCollectionMutationVariables) =>
      paymentService.createPaymentCollection({ cart_id: cartId }),
    onMutate: () => ({ sessionEpoch: getSessionCacheEpoch(queryClient) }),
    onSuccess: async (_data, _variables, context) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
        return
      }

      await queryClient.invalidateQueries({ queryKey: queryKeys.carts.all })
    },
  })
}
