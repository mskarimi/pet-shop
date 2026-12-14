"use client"

import {
  addToCart,
  deleteLineItem,
  refreshCartPricing,
  updateLineItem,
} from "@lib/data/cart"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { cartService } from "@lib/api/services/carts"
import { fulfillmentService } from "@lib/api/services/fulfillment"

import type { CheckoutQuoteScope } from "../views/checkout/utils/line-item-pricing"
import { applyRefreshCartPricingCacheUpdate } from "./cart-cache"
import { checkoutCartQueryOptions, currentCartQueryOptions } from "./cart-options"
import { queryKeys } from "./keys"
import {
  getSessionCacheEpoch,
  isCurrentSessionCacheEpoch,
  runWithSessionEpoch,
} from "./session-cache"

export const useCurrentCartQuery = () => useQuery(currentCartQueryOptions())

export const useCheckoutCartQuery = (fields: string) =>
  useQuery(checkoutCartQueryOptions(fields))

export const useCartShippingOptionsQuery = (cartId?: string) =>
  useQuery({
    queryKey: queryKeys.carts.shippingOptions(cartId),
    queryFn: ({ client, signal }) =>
      runWithSessionEpoch(client, () =>
        fulfillmentService.listShippingOptions({ cart_id: cartId }, { signal }),
      ),
    enabled: Boolean(cartId),
  })

type AddCartShippingMethodMutationVariables = {
  cartId: string
  optionId: string
  data?: Record<string, unknown>
}

export const useAddCartShippingMethodMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      cartId,
      optionId,
      data,
    }: AddCartShippingMethodMutationVariables) =>
      cartService.addShippingMethod(cartId, { option_id: optionId, data }),
    onMutate: () => ({ sessionEpoch: getSessionCacheEpoch(queryClient) }),
    onSuccess: async (_data, _variables, context) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
        return
      }

      await queryClient.invalidateQueries({ queryKey: queryKeys.carts.all })
    },
  })
}

export const useAddToCartMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: addToCart,
    onMutate: () => ({ sessionEpoch: getSessionCacheEpoch(queryClient) }),
    onSuccess: async (_data, _variables, context) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
        return
      }

      await queryClient.invalidateQueries({ queryKey: queryKeys.carts.all })
    },
  })
}

type UpdateCartLineItemMutationVariables = {
  lineId: string
  quantity: number
  cartId?: string
  signal?: AbortSignal
}

const updateCartLineItem = async ({
  cartId,
  lineId,
  quantity,
  signal,
}: UpdateCartLineItemMutationVariables): Promise<void> => {
  if (cartId) {
    await cartService.updateLineItem(cartId, lineId, { quantity }, { signal })
    return undefined
  }

  return updateLineItem({ lineId, quantity })
}

export const useUpdateCartLineItemMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: updateCartLineItem,
    onMutate: () => ({ sessionEpoch: getSessionCacheEpoch(queryClient) }),
    onSuccess: async (_data, _variables, context) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
        return
      }

      await queryClient.invalidateQueries({ queryKey: queryKeys.carts.all })
    },
  })
}

type DeleteCartLineItemMutationVariables =
  | string
  | {
      cartId?: string
      lineId: string
      signal?: AbortSignal
    }

const deleteCartLineItem = async (
  variables: DeleteCartLineItemMutationVariables,
): Promise<void> => {
  if (typeof variables === "string") {
    return deleteLineItem(variables)
  }

  const { cartId, lineId, signal } = variables

  if (cartId) {
    await cartService.deleteLineItem(cartId, lineId, { signal })
    return undefined
  }

  return deleteLineItem(lineId)
}

export const useRefreshCartPricingMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      cartId,
      fields,
    }: {
      cartId?: string
      fields?: string
      checkoutQuoteScope?: CheckoutQuoteScope
      isCurrentRequest?: () => boolean
    }) => refreshCartPricing(cartId, fields),
    onMutate: () => ({ sessionEpoch: getSessionCacheEpoch(queryClient) }),
    onSuccess: async (result, variables, context) => {
      await applyRefreshCartPricingCacheUpdate({
        queryClient,
        sessionEpoch: context?.sessionEpoch,
        result,
        fields: variables.fields,
        checkoutQuoteScope: variables.checkoutQuoteScope,
        isCurrentRequest: variables.isCurrentRequest,
      })
    },
  })
}

export const useDeleteCartLineItemMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: deleteCartLineItem,
    onMutate: () => ({ sessionEpoch: getSessionCacheEpoch(queryClient) }),
    onSuccess: async (_data, _variables, context) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
        return
      }

      await queryClient.invalidateQueries({ queryKey: queryKeys.carts.all })
    },
  })
}
