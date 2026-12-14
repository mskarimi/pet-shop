"use client"

import type { QueryClient } from "@tanstack/react-query"
import type { RefreshCartPricingActionResult } from "../lib/data/cart"

import { CHECKOUT_CART_FIELDS } from "../lib/data/cart-fields"
import { validateCheckoutQuote, type CheckoutQuote, type CheckoutQuoteScope } from "../views/checkout/utils/line-item-pricing"
import { queryKeys } from "./keys"
import { isCurrentSessionCacheEpoch } from "./session-cache"

export const clearActiveCartQueryState = async (
  queryClient: QueryClient,
  isCurrent: () => boolean = () => true,
) => {
  await queryClient.cancelQueries({ queryKey: queryKeys.carts.all })
  if (!isCurrent()) return

  queryClient.removeQueries({ queryKey: queryKeys.carts.all })
  queryClient.removeQueries({ queryKey: ["fulfillment"] })
  queryClient.setQueryData(queryKeys.carts.current, null)

  await queryClient.invalidateQueries({ queryKey: queryKeys.orders.all })
}

type ApplyRefreshCartPricingCacheUpdateParams = {
  queryClient: QueryClient
  sessionEpoch: number | undefined
  result: RefreshCartPricingActionResult
  fields?: string
  checkoutQuoteScope?: CheckoutQuoteScope
  isCurrentRequest?: () => boolean
}

export const publishCheckoutQuote = async (
  queryClient: QueryClient,
  quote: CheckoutQuote,
  isCurrent: () => boolean,
) => {
  if (!isCurrent()) return false

  await Promise.all([
    queryClient.cancelQueries({ queryKey: queryKeys.carts.current }),
    queryClient.cancelQueries({ queryKey: queryKeys.carts.checkout }),
  ])
  if (!isCurrent()) return false

  queryClient.setQueryData(queryKeys.carts.current, quote.cart)
  queryClient.setQueryData(queryKeys.carts.checkout, quote.cart)
  return true
}

/**
 * Updates cart caches after a pricing refresh while invalidating stale checkout
 * data whenever the refresh used regular cart fields instead of checkout fields.
 */
export const applyRefreshCartPricingCacheUpdate = async ({
  queryClient,
  sessionEpoch,
  result,
  fields,
  checkoutQuoteScope,
  isCurrentRequest,
}: ApplyRefreshCartPricingCacheUpdateParams) => {
  const isCurrent = () =>
    isCurrentSessionCacheEpoch(queryClient, sessionEpoch) &&
    (isCurrentRequest?.() ?? true)

  if (!isCurrent()) {
    return
  }

  if (result.ok) {
    if (fields === CHECKOUT_CART_FIELDS) {
      const quote = validateCheckoutQuote(result, checkoutQuoteScope)
      if (quote) await publishCheckoutQuote(queryClient, quote, isCurrent)
      return
    }

    await Promise.all([
      queryClient.cancelQueries({ queryKey: queryKeys.carts.current }),
      queryClient.cancelQueries({ queryKey: queryKeys.carts.checkout }),
    ])
    if (!isCurrent()) {
      return
    }

    queryClient.setQueryData(queryKeys.carts.current, result.cart)
    await queryClient.invalidateQueries({ queryKey: queryKeys.carts.checkout })
    return
  }

  if (result.cleared) {
    await clearActiveCartQueryState(queryClient, isCurrent)
  }
}
