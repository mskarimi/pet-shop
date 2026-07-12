import type { TFunction } from "i18next"

import { ApiError } from "@lib/api/errors"
import { convertToLocale } from "@lib/util/money"

export const EMPTY_WALLET_VALUE = "—"

const walletDescriptionKeys = {
  "Wallet top-up via Jibimo":
    "wallet.transactions.descriptions.walletTopUpJibimo",
  "Refund for canceled order":
    "wallet.transactions.descriptions.cancelledOrderRefund",
  "Refund for canceled order to store credit":
    "wallet.transactions.descriptions.cancelledOrderRefund",
  "Gift card usage": "wallet.transactions.descriptions.giftCardUsage",
  "Gift card redemption": "wallet.transactions.descriptions.giftCardRedemption",
  "Store credit refund": "wallet.transactions.descriptions.storeCreditRefund",
} as const

const walletDescriptionPatterns = [
  {
    pattern: /^Wallet top-up via Jibimo \(reference: (.+)\)$/,
    key: "wallet.transactions.descriptions.walletTopUpJibimoWithReference",
    valueName: "reference",
  },
  {
    pattern: /^Refund for canceled order #(.+) to store credit$/,
    key: "wallet.transactions.descriptions.cancelledOrderRefundWithOrder",
    valueName: "order",
  },
  {
    pattern: /^Store credit refund for order #(.+)$/,
    key: "wallet.transactions.descriptions.storeCreditRefundWithOrder",
    valueName: "order",
  },
] as const

export const getWalletTransactionDescription = (
  description: string | null | undefined,
  t: TFunction,
): string => {
  const normalizedDescription = description?.trim()

  if (!normalizedDescription) {
    return t("wallet.transactions.descriptions.generic")
  }

  const fixedKey =
    walletDescriptionKeys[
      normalizedDescription as keyof typeof walletDescriptionKeys
    ]

  if (fixedKey) {
    return t(fixedKey)
  }

  for (const { pattern, key, valueName } of walletDescriptionPatterns) {
    const match = normalizedDescription.match(pattern)

    if (match?.[1]) {
      return t(key, { [valueName]: match[1] })
    }
  }

  return normalizedDescription
}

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
    hour: "2-digit",
    minute: "2-digit",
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
