import type { HttpTypes } from "@medusajs/types"

import { normalizeCommerceMediaUrl } from "../media/public-url"

export const getCartLineItemImage = (
  item: HttpTypes.StoreCartLineItem,
): string | null => {
  const candidates = [
    item.thumbnail,
    item.product?.thumbnail,
    ...(item.product?.images?.map((image) => image.url) ?? []),
  ]

  for (const candidate of candidates) {
    const image = normalizeCommerceMediaUrl(candidate)

    if (image) {
      return image
    }
  }

  return null
}
