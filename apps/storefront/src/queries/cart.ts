"use client"

import { useQuery } from "@tanstack/react-query"
import { fulfillmentService } from "@services/fulfillment"

import { queryKeys } from "./keys"

export const useCartShippingOptionsQuery = (cartId?: string) =>
  useQuery({
    queryKey: queryKeys.carts.shippingOptions(cartId),
    queryFn: () => fulfillmentService.listShippingOptions({ cart_id: cartId }),
    enabled: Boolean(cartId),
  })
