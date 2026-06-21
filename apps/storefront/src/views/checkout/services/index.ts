"use server"

import { updateCart } from "@lib/data/cart"
import type { HttpTypes } from "@medusajs/types"

export type ApplyCheckoutAddressResult = {
  error?: string
}

const addressToCartAddress = (
  address: HttpTypes.StoreCustomerAddress,
): NonNullable<HttpTypes.StoreUpdateCart["shipping_address"]> => ({
  first_name: address.first_name ?? "",
  last_name: address.last_name ?? "",
  address_1: address.address_1 ?? "",
  address_2: address.address_2 ?? "",
  company: address.company ?? "",
  postal_code: address.postal_code ?? "",
  city: address.city ?? "",
  country_code: address.country_code ?? "ir",
  province: address.province ?? "",
  phone: address.phone ?? "",
})

export async function applyCheckoutAddress(
  address: HttpTypes.StoreCustomerAddress,
  email?: string | null,
): Promise<ApplyCheckoutAddressResult> {
  try {
    const cartAddress = addressToCartAddress(address)

    await updateCart({
      shipping_address: cartAddress,
      billing_address: cartAddress,
      email: email ?? undefined,
    })

    return {}
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Unable to apply address",
    }
  }
}
