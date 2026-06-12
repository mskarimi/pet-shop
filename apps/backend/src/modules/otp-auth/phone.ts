import { MedusaError } from "@medusajs/framework/utils"

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹"
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩"

export const convertPersianAndArabicDigits = (value: string): string => {
  return value
    .split("")
    .map((char) => {
      const persianIndex = PERSIAN_DIGITS.indexOf(char)
      if (persianIndex >= 0) {
        return String(persianIndex)
      }

      const arabicIndex = ARABIC_DIGITS.indexOf(char)
      if (arabicIndex >= 0) {
        return String(arabicIndex)
      }

      return char
    })
    .join("")
}

export const normalizeIranianMobilePhone = (value: string): string => {
  const converted = convertPersianAndArabicDigits(value).trim()
  const compact = converted.replace(/[\s\-().]/g, "")

  let digits = compact
  if (digits.startsWith("+")) {
    digits = digits.slice(1)
  }

  if (!/^\d+$/.test(digits)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid phone number")
  }

  if (digits.startsWith("0098")) {
    digits = digits.slice(2)
  } else if (digits.startsWith("0") && digits.length === 11) {
    digits = `98${digits.slice(1)}`
  } else if (digits.startsWith("9") && digits.length === 10) {
    digits = `98${digits}`
  }

  if (!/^989\d{9}$/.test(digits)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid phone number")
  }

  return `+${digits}`
}
