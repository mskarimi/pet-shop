import type { HttpTypes } from "@medusajs/types"

export type CheckoutViewProps = {
  cart: HttpTypes.StoreCart | null
  customer: HttpTypes.StoreCustomer
}

export type CheckoutContentSectionProps = CheckoutViewProps
