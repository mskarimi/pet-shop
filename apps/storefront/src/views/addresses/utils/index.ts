import type { HttpTypes } from "@medusajs/types"

export const getAddressFullName = (
  address: HttpTypes.StoreCustomerAddress,
) =>
  [address.first_name, address.last_name]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(" ")

export const getAddressLines = (address: HttpTypes.StoreCustomerAddress) => {
  const streetLine = [address.address_1, address.address_2]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join("، ")

  const cityLine = [address.postal_code, address.city]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join("، ")

  const provinceLine = [address.province, address.country_code?.toUpperCase()]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join("، ")

  return [streetLine, cityLine, provinceLine].filter(Boolean)
}
