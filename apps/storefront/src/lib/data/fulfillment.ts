"use server"

import { HttpTypes } from "@medusajs/types"
import { fulfillmentService } from "@services/fulfillment"
import { getAuthHeaders } from "./cookies"

export const listCartShippingMethods = async (cartId: string) => {
  const headers = {
    ...(await getAuthHeaders()),
  }

  return fulfillmentService
    .listShippingOptions(
      {
        cart_id: cartId,
      },
      { headers },
    )
    .then(({ shipping_options }) => shipping_options)
    .catch(() => {
      return null
    })
}

export const calculatePriceForShippingOption = async (
  optionId: string,
  cartId: string,
  data?: Record<string, unknown>,
) => {
  const headers = {
    ...(await getAuthHeaders()),
  }

  const body: { cart_id: string; data?: Record<string, unknown> } = {
    cart_id: cartId,
  }

  if (data) {
    body.data = data
  }

  return fulfillmentService
    .calculateShippingOption(optionId, body, { headers })
    .then(({ shipping_option }) => shipping_option)
    .catch((_e) => {
      return null
    })
}

export type StoreCartShippingOption = HttpTypes.StoreCartShippingOption
