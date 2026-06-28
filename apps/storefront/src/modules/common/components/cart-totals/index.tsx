"use client"

import { t } from "@lib/i18n"
import { convertToLocale } from "@lib/util/money"
import React from "react"

type CartTotalsProps = {
  totals: {
    total?: number | null
    subtotal?: number | null
    tax_total?: number | null
    currency_code: string
    item_subtotal?: number | null
    shipping_subtotal?: number | null
    discount_subtotal?: number | null
  }
  variant?: "default" | "card"
  hideShipping?: boolean
}

const CartTotals: React.FC<CartTotalsProps> = ({
  totals,
  variant = "default",
  hideShipping = false,
}) => {
  const {
    currency_code,
    total,
    tax_total,
    item_subtotal,
    shipping_subtotal,
    discount_subtotal,
  } = totals
  const isCard = variant === "card"

  return (
    <div
      className={
        isCard
          ? "rounded-3xl border border-slate-100 bg-slate-50 p-4"
          : undefined
      }
    >
      <div
        className={
          isCard
            ? "flex flex-col gap-y-3 text-sm font-semibold text-slate-500"
            : "flex flex-col gap-y-2 text-sm leading-medium font-normal text-ui-fg-subtle"
        }
      >
        <div className="flex items-center justify-between gap-4">
          <span>{t("cart.subtotal")}</span>
          <span
            className={isCard ? "text-slate-950" : undefined}
            data-testid="cart-subtotal"
            data-value={item_subtotal || 0}
          >
            {convertToLocale({ amount: item_subtotal ?? 0, currency_code })}
          </span>
        </div>
        {!hideShipping ? (
          <div className="flex items-center justify-between gap-4">
            <span>{t("cart.shipping")}</span>
            <span
              className={isCard ? "text-slate-950" : undefined}
              data-testid="cart-shipping"
              data-value={shipping_subtotal || 0}
            >
              {convertToLocale({
                amount: shipping_subtotal ?? 0,
                currency_code,
              })}
            </span>
          </div>
        ) : null}
        {!!discount_subtotal && (
          <div className="flex items-center justify-between gap-4">
            <span>{t("cart.discount")}</span>
            <span
              className={isCard ? "text-emerald-600" : "text-ui-fg-interactive"}
              data-testid="cart-discount"
              data-value={discount_subtotal || 0}
            >
              -
              {convertToLocale({
                amount: discount_subtotal ?? 0,
                currency_code,
              })}
            </span>
          </div>
        )}
        <div className="flex justify-between gap-4">
          <span>{t("cart.taxes")}</span>
          <span
            className={isCard ? "text-slate-950" : undefined}
            data-testid="cart-taxes"
            data-value={tax_total || 0}
          >
            {convertToLocale({ amount: tax_total ?? 0, currency_code })}
          </span>
        </div>
      </div>
      <div
        className={
          isCard
            ? "my-4 h-px w-full bg-slate-200"
            : "h-px w-full border-b border-gray-200 my-4"
        }
      />
      <div
        className={
          isCard
            ? "flex items-center justify-between gap-4 text-slate-950"
            : "flex items-center justify-between text-ui-fg-base mb-2 text-sm leading-medium font-normal"
        }
      >
        <span className={isCard ? "text-base font-black" : undefined}>
          {t("cart.total")}
        </span>
        <span
          className={
            isCard
              ? "text-xl font-black text-emerald-600"
              : "text-lg leading-[1.8rem] font-medium"
          }
          data-testid="cart-total"
          data-value={total || 0}
        >
          {convertToLocale({ amount: total ?? 0, currency_code })}
        </span>
      </div>
      {!isCard && <div className="h-px w-full border-b border-gray-200 mt-4" />}
    </div>
  )
}

export default CartTotals
