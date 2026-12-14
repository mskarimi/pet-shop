import type { QueryClient } from "@tanstack/react-query"
import type { CartQuoteConflictPayload } from "@lib/api/services/carts"
import type { RefreshCartPricingActionResult } from "@lib/data/cart"

import { clearActiveCartQueryState, publishCheckoutQuote } from "../../../queries/cart-cache"
import { isCurrentSessionCacheEpoch } from "../../../queries/session-cache"
import { validateCheckoutQuote, type CheckoutQuote, type CheckoutQuoteScope } from "./line-item-pricing"

export type CheckoutQuoteConflictResolution =
  | { status: "discarded" }
  | { status: "retry_required" }
  | {
      status: "resolved"
      quote: CheckoutQuote
      previousAmount: number
      currentAmount: number
      currencyCode: string
    }

type ResolveCheckoutQuoteConflictParams = {
  queryClient: QueryClient
  sessionEpoch: number | undefined
  isCurrentRequest?: () => boolean
  checkoutQuoteScope?: CheckoutQuoteScope
  conflict: CartQuoteConflictPayload
  submittedTotal: number | null
  refreshCheckoutQuote: () => Promise<RefreshCartPricingActionResult>
}

export async function resolveCheckoutQuoteConflict({
  queryClient,
  sessionEpoch,
  isCurrentRequest,
  checkoutQuoteScope,
  conflict,
  submittedTotal,
  refreshCheckoutQuote,
}: ResolveCheckoutQuoteConflictParams): Promise<CheckoutQuoteConflictResolution> {
  const isCurrent = () =>
    isCurrentSessionCacheEpoch(queryClient, sessionEpoch) &&
    (isCurrentRequest?.() ?? true)

  if (!isCurrent()) return { status: "discarded" }

  let response: Parameters<typeof validateCheckoutQuote>[0] = conflict
  if (!validateCheckoutQuote(response)) {
    const refreshed = await refreshCheckoutQuote().catch(() => null)
    if (!isCurrent()) return { status: "discarded" }
    if (refreshed && !refreshed.ok && refreshed.cleared) {
      await clearActiveCartQueryState(queryClient, isCurrent)
      if (!isCurrent()) return { status: "discarded" }
    }
    if (!refreshed?.ok) return { status: "retry_required" }
    response = refreshed
  }

  const scopedQuote = validateCheckoutQuote(response, checkoutQuoteScope)
  if (!scopedQuote) return { status: "retry_required" }

  if (!(await publishCheckoutQuote(queryClient, scopedQuote, isCurrent)) || !isCurrent()) {
    return { status: "discarded" }
  }

  return {
    status: "resolved",
    quote: scopedQuote,
    previousAmount: submittedTotal ?? conflict.previous_total,
    currentAmount: scopedQuote.cart.total ?? conflict.current_total,
    currencyCode: scopedQuote.cart.currency_code ?? conflict.currency_code,
  }
}
