type MoneyAmount = number | string | null | undefined

type ConvertToLocaleParams = {
  amount: MoneyAmount
  currency_code?: string | null
  minimumFractionDigits?: number
  maximumFractionDigits?: number
  locale?: string
}

const parseBackendAmount = (amount: MoneyAmount) => {
  if (amount === null || amount === undefined) {
    return null
  }

  if (typeof amount === "number") {
    return Number.isFinite(amount) ? amount : null
  }

  const normalizedAmount = amount.trim().replace(/,/g, "")

  if (!normalizedAmount) {
    return null
  }

  const parsedAmount = Number(normalizedAmount)

  return Number.isFinite(parsedAmount) ? parsedAmount : null
}

export const convertToLocale = ({
  amount,
  minimumFractionDigits = 0,
  maximumFractionDigits = 0,
  locale = "fa-IR",
}: ConvertToLocaleParams) => {
  const backendRialAmount = parseBackendAmount(amount)

  if (backendRialAmount === null) {
    return "—"
  }

  // Backend amounts are Rial; frontend display is Toman, so this conversion is display-only.
  const displayTomanAmount = backendRialAmount / 10

  return `${new Intl.NumberFormat(locale, {
    minimumFractionDigits,
    maximumFractionDigits,
  }).format(displayTomanAmount)} تومان`
}
