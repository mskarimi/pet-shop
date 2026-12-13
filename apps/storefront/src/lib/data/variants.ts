"use server"

import { HttpTypes } from "@medusajs/types"
import { variantService } from "@lib/api/services/variants"

export const retrieveVariant = async (
  variant_id: string,
): Promise<HttpTypes.StoreProductVariant | null> => {
  return await variantService
    .retrieve(variant_id, {
      fields: "*images",
    })
    .then(({ variant }) => variant)
    .catch(() => null)
}
