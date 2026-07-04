"use server"

import { HttpTypes } from "@medusajs/types"
import { variantService } from "@lib/api/services/variants"

import { getStoreRequestHeaders } from "./cookies"

export const retrieveVariant = async (
  variant_id: string,
): Promise<HttpTypes.StoreProductVariant | null> => {
  const headers = await getStoreRequestHeaders()

  return await variantService
    .retrieve(
      variant_id,
      {
        fields: "*images",
      },
      { headers },
    )
    .then(({ variant }) => variant)
    .catch(() => null)
}
