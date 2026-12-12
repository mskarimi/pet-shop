export const SEP_MIN_AMOUNT_RIAL = 10_000
export const SEP_MAX_AMOUNT_RIAL = 1_000_000_000
export const SEP_AMOUNT_OUT_OF_RANGE_CODE = "sep_amount_out_of_range"

export type SepAmountBounds = {
  minAmount: number
  maxAmount: number
}

export type SepApiAmountBounds = {
  min_amount: number
  max_amount: number
}

export function sepCheckoutAmountBounds(): SepAmountBounds {
  return narrowSepAmountBounds(
    process.env.SEP_MIN_AMOUNT_RIAL,
    process.env.SEP_MAX_AMOUNT_RIAL,
  )
}

export function sepCheckoutApiAmountBounds(): SepApiAmountBounds {
  const { minAmount, maxAmount } = sepCheckoutAmountBounds()
  return { min_amount: minAmount, max_amount: maxAmount }
}

export function clampToSepAmountBounds(raw: string | undefined, fallback: number): number {
  if (!raw?.trim()) return fallback
  const parsed = Number(raw.trim())
  if (!Number.isSafeInteger(parsed)) return fallback
  return Math.min(SEP_MAX_AMOUNT_RIAL, Math.max(SEP_MIN_AMOUNT_RIAL, parsed))
}

export function narrowSepAmountBounds(
  rawMin: string | undefined,
  rawMax: string | undefined,
): SepAmountBounds {
  const minAmount = clampToSepAmountBounds(rawMin, SEP_MIN_AMOUNT_RIAL)
  const maxAmount = Math.max(
    minAmount,
    clampToSepAmountBounds(rawMax, SEP_MAX_AMOUNT_RIAL),
  )
  return { minAmount, maxAmount }
}

export function isValidSepAmount(
  amount: number,
  bounds: SepAmountBounds = { minAmount: SEP_MIN_AMOUNT_RIAL, maxAmount: SEP_MAX_AMOUNT_RIAL },
): boolean {
  return (
    Number.isSafeInteger(amount) &&
    amount >= bounds.minAmount &&
    amount <= bounds.maxAmount
  )
}

export function formatSepAmountOutOfRangeMessage(
  bounds: SepAmountBounds = sepCheckoutAmountBounds(),
  context: "checkout" | "wallet_top_up" = "checkout",
): string {
  if (context === "wallet_top_up") {
    return `مبلغ شارژ کیف پول باید عدد صحیح بین ${bounds.minAmount} تا ${bounds.maxAmount} ریال باشد.`
  }
  return `مبلغ سفارش برای پرداخت با درگاه سپ باید عدد صحیح بین ${bounds.minAmount} تا ${bounds.maxAmount} ریال باشد.`
}
