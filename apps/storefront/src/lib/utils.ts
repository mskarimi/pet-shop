import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs.filter(Boolean)))
}

export function persianToEnglishDigits(input: string) {
  return input.replace(/[\u06F0-\u06F9]/g, (char) =>
    String.fromCharCode(char.charCodeAt(0) - 0x06f0 + 48),
  )
}

export function numWithComma(value: string) {
  if (value != null && value !== "" && !isNaN(+value)) {
    const tmp = +value
    return tmp.toLocaleString("en-US")
  }
  return value
}

export function onlyNumberValue(text: string) {
  let tmp = text
  if (tmp.search(",") !== -1 || tmp.search(".") !== -1) {
    tmp = tmp.replace(new RegExp(/,/, "g"), "")
    tmp = tmp.replace(new RegExp(/\./, "g"), "")
  }
  tmp = persianToEnglishDigits(tmp)
  const number = tmp.match(/\d+/g)
  if (number && number.length) {
    tmp = number.join("")
  } else {
    tmp = ""
  }
  return tmp
}

export function normalizePhoneNumber(phoneNumber?: string | null) {
  return phoneNumber?.replace(/\+98/g, "0")
}

export function getMutationErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) {
    return error.message
  }

  return fallback
}
