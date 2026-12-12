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

import { clearActiveCartQueryState } from "./cart-cache"
import { currentCartQueryOptions } from "./cart-options"
import { queryKeys } from "./keys"

export const useCurrentCartQuery = () => useQuery(currentCartQueryOptions())

export const useCartShippingOptionsQuery = (cartId?: string) =>
  useQuery({
    queryKey: queryKeys.carts.shippingOptions(cartId),
    queryFn: () => fulfillmentService.listShippingOptions({ cart_id: cartId }),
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
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.carts.all })
    },
  })
}

export const useAddToCartMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: addToCart,
    onSuccess: async () => {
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
    onSuccess: async () => {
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
    }) => refreshCartPricing(cartId, fields),
    onSuccess: async (result) => {
      if (result.ok) {
        await queryClient.cancelQueries({ queryKey: queryKeys.carts.current })
        queryClient.setQueryData(queryKeys.carts.current, result.cart)
        return
      }
      if (result.cleared) {
        await clearActiveCartQueryState(queryClient)
      }
    },
  })
}

export const useDeleteCartLineItemMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: deleteCartLineItem,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.carts.all })
    },
  })
}
