import type { HttpTypes } from "@medusajs/types"

export type AddressCustomer = Pick<HttpTypes.StoreCustomer, "id" | "addresses">

export type AddressRegion = Pick<HttpTypes.StoreRegion, "id" | "countries">

export type AddressFormActionResult = {
  success: boolean
  error: string | null
}

export type AddressFormMode = "add" | "edit"
