import { HttpTypes } from "@medusajs/types"

export type CartViewProps = {
  cart: HttpTypes.StoreCart | null
  customer: HttpTypes.StoreCustomer | null
}

export type CartItemDisplayType = "full" | "preview"
