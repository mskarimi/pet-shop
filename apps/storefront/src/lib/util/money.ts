import { isEmpty } from "./isEmpty"

type ConvertToLocaleParams = {
  amount: number
  currency_code: string
  minimumFractionDigits?: number
  maximumFractionDigits?: number
  locale?: string
}

export const convertToLocale = ({
  amount,
  currency_code: _currencyCode,
  minimumFractionDigits = 0,
  maximumFractionDigits = 0,
  locale = "fa-IR",
}: ConvertToLocaleParams) => {
  if (isEmpty(_currencyCode)) {
    return amount.toString()
  }

  return `${new Intl.NumberFormat(locale, {
    minimumFractionDigits,
    maximumFractionDigits,
  }).format(amount)} تومان`
}
