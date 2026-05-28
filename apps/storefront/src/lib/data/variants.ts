"use server"

import { HttpTypes } from "@medusajs/types"
import { variantService } from "@services/variants"

import { getAuthHeaders } from "./cookies"

export const retrieveVariant = async (
  variant_id: string,
): Promise<HttpTypes.StoreProductVariant | null> => {
  const authHeaders = await getAuthHeaders()

  if (!authHeaders) return null

  const headers = {
    ...authHeaders,
  }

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
