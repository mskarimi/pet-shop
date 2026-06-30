"use client"

import { addToCart, deleteLineItem, updateLineItem } from "@lib/data/cart"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { cartService } from "@services/carts"
import type { HttpTypes } from "@medusajs/types"
import { fulfillmentService } from "@services/fulfillment"

import { currentCartQueryOptions } from "./cart-options"
import { queryKeys } from "./keys"

export const useCurrentCartQuery = () => useQuery(currentCartQueryOptions())

const hasValidCartShippingAddress = (cart?: HttpTypes.StoreCart | null) =>
  Boolean(
    cart?.shipping_address?.city &&
    cart.shipping_address.province &&
    cart.shipping_address.country_code,
  )

export const useCartShippingOptionsQuery = (
  cartId?: string,
  cart?: HttpTypes.StoreCart | null,
) =>
  useQuery({
    queryKey: queryKeys.carts.shippingOptions(cartId),
    queryFn: () => fulfillmentService.listShippingOptions({ cart_id: cartId }),
    enabled: Boolean(cartId && hasValidCartShippingAddress(cart)),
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

export const useDeleteCartLineItemMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: deleteLineItem,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.carts.all })
    },
  })
}
