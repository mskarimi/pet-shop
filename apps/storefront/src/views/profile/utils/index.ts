import type { ProfileCustomer } from "../types"

export const getProfileInitials = (customer: ProfileCustomer) => {
  const initials = [customer.first_name, customer.last_name]
    .map((value) => value?.trim().charAt(0))
    .filter(Boolean)
    .join("")

  return initials || "؟"
}

export const getProfileDisplayName = (customer: ProfileCustomer) => {
  const displayName = [customer.first_name, customer.last_name]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(" ")

  return displayName || customer.phone || customer.email || "—"
}
