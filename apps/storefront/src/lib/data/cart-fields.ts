export const CART_LINE_ITEM_FIELDS =
  "*items, *items.product, *items.product.images, *items.variant, *items.variant.options, *items.variant.options.option, *items.thumbnail, *items.metadata, +items.total"

export const DEFAULT_CART_FIELDS =
  `${CART_LINE_ITEM_FIELDS}, *region, *promotions, +shipping_methods.name, completed_at`

export const CHECKOUT_LINE_ITEM_PRICING_FIELDS =
  "+items.subtotal, +items.original_subtotal, +items.tax_total, +items.original_tax_total, +items.discount_total, +items.discount_tax_total"

export const CHECKOUT_CART_FIELDS =
  `${CART_LINE_ITEM_FIELDS}, ${CHECKOUT_LINE_ITEM_PRICING_FIELDS}, *region, *promotions, +shipping_methods.name, *shipping_address, *payment_collection, *payment_collection.payment_sessions, *credit_lines, completed_at`
