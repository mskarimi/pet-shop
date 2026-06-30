import type { ReactNode } from "react"

import type { HttpTypes } from "@medusajs/types"

import type { AddressFormMode, AddressRegion } from "../../types"

export type AddressFormDialogProps = {
  mode: AddressFormMode
  region: AddressRegion
  address?: HttpTypes.StoreCustomerAddress
  trigger: ReactNode
}

export type AddressWithLocationMetadata = HttpTypes.StoreCustomerAddress & {
  metadata?: {
    province_code?: unknown
    city_code?: unknown
  } | null
}
