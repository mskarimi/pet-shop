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

export const mobilePhoneRegex = /^(\+989\d{9}|989\d{9}|09\d{9})$/
export const postalCodeRegex = /^(\d{10})$/

export const isValidMobilePhone = (value: string) =>
  mobilePhoneRegex.test(value.trim())

export const isValidPostalCode = (value: string) =>
  postalCodeRegex.test(value.trim())
