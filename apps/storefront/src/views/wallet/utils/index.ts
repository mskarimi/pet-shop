import { ApiError } from "@lib/api/errors"
import { convertToLocale } from "@lib/util/money"

export const EMPTY_WALLET_VALUE = "—"

export const formatWalletAmount = (
  amount?: number | null,
  currencyCode?: string | null,
) => {
  if (typeof amount !== "number" || !currencyCode) {
    return EMPTY_WALLET_VALUE
  }

  return convertToLocale({ amount, currency_code: currencyCode })
}

export const formatWalletDate = (date?: string | Date | null) => {
  if (!date) {
    return EMPTY_WALLET_VALUE
  }

  const parsedDate = new Date(date)

  if (Number.isNaN(parsedDate.getTime())) {
    return EMPTY_WALLET_VALUE
  }

  return new Intl.DateTimeFormat("fa-IR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(parsedDate)
}

export const getWalletErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof ApiError && error.message) {
    return error.message
  }

  if (error instanceof Error && error.message) {
    return error.message
  }

  return fallback
}
