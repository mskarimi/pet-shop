export const CART_LINE_ITEM_FIELDS =
  "*items, *items.product, *items.product.images, *items.variant, *items.thumbnail, *items.metadata, +items.total"

export const DEFAULT_CART_FIELDS =
  `${CART_LINE_ITEM_FIELDS}, *region, *promotions, +shipping_methods.name, completed_at`
