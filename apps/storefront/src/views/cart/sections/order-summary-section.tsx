"use client"

import { Button } from "@components/ui"
import { t } from "@lib/i18n"
import { HttpTypes } from "@medusajs/types"
import CartTotals from "@modules/common/components/cart-totals"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

type OrderSummarySectionProps = {
  cart: HttpTypes.StoreCart
  isRefreshingPrices?: boolean
  hasRefreshError?: boolean
}

export function OrderSummarySection({
  cart,
  isRefreshingPrices = false,
  hasRefreshError = false,
}: OrderSummarySectionProps) {
  const checkoutDisabled = isRefreshingPrices || hasRefreshError

  return (
    <div className="overflow-hidden rounded-[2rem] bg-white shadow-sm ring-1 ring-slate-100">
      <div className="bg-slate-950 p-6 text-white">
        <p className="text-xs font-black uppercase tracking-[0.22em] text-emerald-300">
          {t("cart.secureCheckout")}
        </p>
        <h2 className="mt-2 text-2xl font-black">{t("cart.summary")}</h2>
        <p className="mt-2 text-sm leading-6 text-slate-300">
          {t("cart.summaryDescription")}
        </p>
      </div>

      <div className="flex flex-col gap-5 p-5 md:p-6">
        {/*<DiscountCode cart={cart} />*/}
        <CartTotals totals={cart} variant="card" />

        <div className="flex flex-col gap-3">
          {checkoutDisabled ? (
            <Button
              type="button"
              size="lg"
              className="w-full"
              disabled
              isLoading={isRefreshingPrices}
              loadingContent={t("cart.refreshingPrices")}
              data-testid="checkout-button"
            >
              {t("cart.checkout")}
            </Button>
          ) : (
            <Button
              asChild
              size="lg"
              className="w-full"
              data-testid="checkout-button"
            >
              <LocalizedClientLink href={`/account/checkout`}>
                {t("cart.checkout")}
              </LocalizedClientLink>
            </Button>
          )}
          <Button asChild variant="outline" size="lg" className="w-full">
            <LocalizedClientLink href="/categories">
              {t("cart.continueShopping")}
            </LocalizedClientLink>
          </Button>
        </div>

        <div className="rounded-2xl bg-emerald-50 p-4 text-sm font-semibold leading-6 text-emerald-800">
          {t("cart.supportNote")}
        </div>
      </div>
    </div>
  )
}
