"use client"

import { CreditCard, StoreCredits } from "@medusajs/icons"

import { useTranslate } from "@lib/i18n/client"
import { convertToLocale } from "@lib/util/money"
import { cn } from "@lib/utils"
import type {
  CheckoutPaymentMethod,
  SepCheckoutEligibility,
} from "../utils/sep-limits"

export type { CheckoutPaymentMethod }

export type PaymentMethodSelectorProps = {
  selectedMethod: CheckoutPaymentMethod | null
  onMethodChange: (method: CheckoutPaymentMethod) => void
  isAuthenticated: boolean
  walletBalance: number | null
  isWalletBalanceLoading: boolean
  walletBalanceError: boolean
  payableAmount: number | null
  currencyCode: string
  onlinePaymentEnabled: boolean
  sepEligibility: SepCheckoutEligibility
}

export function PaymentMethodSelector({
  selectedMethod,
  onMethodChange,
  isAuthenticated,
  walletBalance,
  isWalletBalanceLoading,
  walletBalanceError,
  payableAmount,
  currencyCode,
  onlinePaymentEnabled,
  sepEligibility,
}: PaymentMethodSelectorProps) {
  const { t } = useTranslate("common")
  const hasValidPayableAmount =
    typeof payableAmount === "number" && Number.isFinite(payableAmount)
  const walletHasBalance = typeof walletBalance === "number"
  const walletHasUsableBalance =
    walletHasBalance &&
    hasValidPayableAmount &&
    payableAmount > 0 &&
    walletBalance >= payableAmount
  const isWalletEnabled =
    isAuthenticated &&
    !isWalletBalanceLoading &&
    !walletBalanceError &&
    walletHasUsableBalance

  const formattedWalletBalance = walletHasBalance
    ? convertToLocale({ amount: walletBalance, currency_code: currencyCode })
    : t("checkout.paymentMethod.balanceUnavailable")
  const formattedPayableAmount = hasValidPayableAmount
    ? convertToLocale({ amount: payableAmount, currency_code: currencyCode })
    : t("checkout.paymentMethod.payableUnavailable")

  const walletDisabledReason = !isAuthenticated
    ? t("checkout.paymentMethod.authRequired")
    : isWalletBalanceLoading
      ? t("checkout.paymentMethod.balanceLoading")
      : walletBalanceError
        ? t("checkout.paymentMethod.balanceUnavailable")
        : !hasValidPayableAmount || payableAmount <= 0
          ? t("checkout.paymentMethod.payableUnavailable")
          : !walletHasUsableBalance
            ? t("checkout.paymentMethod.insufficientBalance")
            : null

  const formattedSepBounds = sepEligibility.bounds
    ? {
        min: convertToLocale({
          amount: sepEligibility.bounds.minAmount,
          currency_code: currencyCode,
        }),
        max: convertToLocale({
          amount: sepEligibility.bounds.maxAmount,
          currency_code: currencyCode,
        }),
      }
    : null

  const sepStatusText = (() => {
    switch (sepEligibility.reason) {
      case "bounds_loading":
        return t("checkout.paymentMethod.sepBoundsLoading")
      case "bounds_unavailable":
        return t("checkout.paymentMethod.sepBoundsUnavailable")
      case "quote_unavailable":
        return t("checkout.paymentMethod.sepQuoteUnavailable")
      case "below_min":
        return formattedSepBounds
          ? t("checkout.paymentMethod.sepBelowMin", formattedSepBounds)
          : t("checkout.paymentMethod.sepBoundsUnavailable")
      case "above_max":
        return formattedSepBounds
          ? t("checkout.paymentMethod.sepAboveMax", formattedSepBounds)
          : t("checkout.paymentMethod.sepBoundsUnavailable")
      case null:
        return formattedSepBounds
          ? t("checkout.paymentMethod.sepRange", formattedSepBounds)
          : null
      default:
        return null
    }
  })()

  const isSepOutOfRange =
    sepEligibility.reason === "below_min" ||
    sepEligibility.reason === "above_max" ||
    sepEligibility.reason === "bounds_unavailable"

  return (
    <section className="space-y-3" aria-labelledby="payment-method-title">
      <div>
        <h3 id="payment-method-title" className="text-lg font-black text-slate-950">
          {t("checkout.paymentMethod.title")}
        </h3>
        <p className="mt-1 text-sm leading-6 text-slate-600">
          {t("checkout.paymentMethod.description")}
        </p>
      </div>

      <div className="grid gap-3 small:grid-cols-2">
        <button
          type="button"
          disabled={!isWalletEnabled}
          aria-pressed={selectedMethod === "wallet"}
          onClick={() => onMethodChange("wallet")}
          className={cn(
            "rounded-3xl border p-4 text-start transition disabled:cursor-not-allowed disabled:opacity-70",
            selectedMethod === "wallet" && isWalletEnabled
              ? "border-emerald-500 bg-emerald-50 shadow-sm shadow-emerald-950/5"
              : "border-slate-200 bg-slate-50 hover:border-emerald-200 hover:bg-emerald-50",
          )}
        >
          <span className="flex items-center gap-2 text-base font-black text-slate-950">
            <StoreCredits className="size-5 text-emerald-700" />
            {t("checkout.paymentMethod.wallet")}
          </span>
          <span className="mt-3 block text-sm font-semibold text-slate-700">
            {t("checkout.paymentMethod.walletBalance", {
              amount: isWalletBalanceLoading
                ? t("common.loading")
                : formattedWalletBalance,
            })}
          </span>
          <span className="mt-1 block text-xs leading-5 text-slate-500">
            {walletDisabledReason ?? t("checkout.paymentMethod.walletAvailable")}
          </span>
        </button>

        {sepEligibility.availableInRegion ? (
          <button
            type="button"
            disabled={!sepEligibility.eligible}
            aria-pressed={selectedMethod === "sep" && sepEligibility.eligible}
            onClick={() => {
              if (sepEligibility.eligible) {
                onMethodChange("sep")
              }
            }}
            className={cn(
              "rounded-3xl border p-4 text-start transition disabled:cursor-not-allowed disabled:opacity-70",
              selectedMethod === "sep" && sepEligibility.eligible
                ? "border-emerald-500 bg-emerald-50 shadow-sm shadow-emerald-950/5"
                : "border-slate-200 bg-slate-50 hover:border-emerald-200 hover:bg-emerald-50",
            )}
          >
            <span className="flex items-center gap-2 text-base font-black text-slate-950">
              <CreditCard className="size-5 text-emerald-700" />
              {t("checkout.paymentMethod.sep")}
            </span>
            <span className="mt-3 block text-sm font-semibold text-slate-700">
              {t("checkout.paymentMethod.payableAmount", {
                amount: formattedPayableAmount,
              })}
            </span>
            {sepStatusText ? (
              <span
                className={cn(
                  "mt-1 block text-xs leading-5",
                  isSepOutOfRange ? "text-rose-700" : "text-slate-500",
                )}
              >
                {sepStatusText}
              </span>
            ) : null}
          </button>
        ) : null}

        {onlinePaymentEnabled ? (
          <button
            type="button"
            aria-pressed={selectedMethod === "online"}
            onClick={() => onMethodChange("online")}
            className={cn(
              "rounded-3xl border p-4 text-start transition",
              selectedMethod === "online"
                ? "border-emerald-500 bg-emerald-50 shadow-sm shadow-emerald-950/5"
                : "border-slate-200 bg-slate-50 hover:border-emerald-200 hover:bg-emerald-50",
            )}
          >
            <span className="flex items-center gap-2 text-base font-black text-slate-950">
              <CreditCard className="size-5 text-emerald-700" />
              {t("checkout.paymentMethod.online")}
            </span>
            <span className="mt-3 block text-sm font-semibold text-slate-700">
              {t("checkout.paymentMethod.payableAmount", {
                amount: formattedPayableAmount,
              })}
            </span>
          </button>
        ) : null}
      </div>

      {walletBalanceError ? (
        <p className="rounded-2xl bg-amber-50 p-3 text-sm font-semibold leading-6 text-amber-700">
          {t("checkout.paymentMethod.fallbackToOnline")}
        </p>
      ) : null}
    </section>
  )
}
