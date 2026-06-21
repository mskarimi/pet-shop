import type { HttpTypes } from "@medusajs/types"

export type ProfileCustomer = Pick<
  HttpTypes.StoreCustomer,
  "id" | "first_name" | "last_name" | "phone" | "email"
>

export type ProfileFormValues = {
  first_name: string
  last_name: string
}

export type UpdateProfileActionError = {
  message?: string
}

export type UpdateProfileActionResult =
  | {
      customer: HttpTypes.StoreCustomer
      error?: never
    }
  | {
      customer?: never
      error: UpdateProfileActionError
    }
