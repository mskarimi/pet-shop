import type { HttpTypes } from "@medusajs/types"

const DISCOUNT_EPSILON_RIAL = 1e-6

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value)

/**
 * Checks whether every line item on a cart includes the six pre-tax/discount
 * pricing fields required by the checkout view.
 */
export function hasCheckoutLineItemPricingFields(
  cart: Pick<HttpTypes.StoreCart, "items"> | null | undefined,
): boolean {
  return Array.isArray(cart?.items) && cart.items.every(
    (item) =>
      isFiniteNumber(item?.subtotal) &&
      isFiniteNumber(item.original_subtotal) &&
      isFiniteNumber(item.tax_total) &&
      isFiniteNumber(item.original_tax_total) &&
      isFiniteNumber(item.discount_total) &&
      isFiniteNumber(item.discount_tax_total),
  )
}

export type CheckoutQuoteScope = {
  cartId: string
  removedLineIds: ReadonlySet<string>
}

export function validateCheckoutQuote(
  response: { cart?: HttpTypes.StoreCart | null; quote_revision?: unknown },
  scope?: CheckoutQuoteScope,
) {
  const { cart, quote_revision: quoteRevision } = response
  if (
    !cart ||
    typeof quoteRevision !== "string" ||
    !quoteRevision.trim() ||
    !hasCheckoutLineItemPricingFields(cart) ||
    (scope && (
      cart.id !== scope.cartId ||
      cart.items?.some(({ id }) => scope.removedLineIds.has(id))
    ))
  ) {
    return null
  }

  return { cart, quoteRevision }
}

export type CheckoutQuote = NonNullable<ReturnType<typeof validateCheckoutQuote>>

export type CheckoutLineItemPreTaxPrices = {
  currentLineTotal: number
  originalLineTotal: number
  currentUnitPrice: number
  originalUnitPrice: number
  hasReducedPrice: boolean
}

export type CheckoutLineItemPricingInput = Pick<
  HttpTypes.StoreCartLineItem,
  | "quantity"
  | "unit_price"
  | "subtotal"
  | "original_subtotal"
  | "total"
  | "original_total"
  | "tax_total"
  | "original_tax_total"
  | "discount_total"
  | "discount_tax_total"
>

/**
 * Derives pre-tax unit and line totals in Rial from Medusa cart line-item fields.
 */
export function getCheckoutLineItemPreTaxPrices(
  item: CheckoutLineItemPricingInput,
): CheckoutLineItemPreTaxPrices {
  const quantity =
    isFiniteNumber(item.quantity) && item.quantity > 0 ? item.quantity : 1

  const originalLineTotal = isFiniteNumber(item.original_subtotal)
    ? item.original_subtotal
    : isFiniteNumber(item.subtotal)
      ? item.subtotal
      : isFiniteNumber(item.original_total) &&
          isFiniteNumber(item.original_tax_total)
        ? Math.max(0, item.original_total - item.original_tax_total)
        : isFiniteNumber(item.unit_price)
          ? item.unit_price * quantity
          : 0

  const currentLineTotal =
    isFiniteNumber(item.subtotal) &&
    isFiniteNumber(item.discount_total) &&
    isFiniteNumber(item.discount_tax_total)
      ? Math.max(
          0,
          item.subtotal -
            Math.max(0, item.discount_total - item.discount_tax_total),
        )
      : isFiniteNumber(item.total) && isFiniteNumber(item.tax_total)
        ? Math.max(0, item.total - item.tax_total)
        : isFiniteNumber(item.subtotal)
          ? item.subtotal
          : originalLineTotal

  const hasReducedPrice =
    originalLineTotal - currentLineTotal > DISCOUNT_EPSILON_RIAL

  return {
    currentLineTotal,
    originalLineTotal,
    currentUnitPrice: currentLineTotal / quantity,
    originalUnitPrice: originalLineTotal / quantity,
    hasReducedPrice,
  }
}
