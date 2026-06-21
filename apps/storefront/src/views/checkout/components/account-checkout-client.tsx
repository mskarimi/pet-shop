"use client"

import { useCurrentCartQuery } from "@queries/cart"
import { useCustomerQuery } from "@queries/customers"
import { useTranslate } from "@lib/i18n/client"

import { CheckoutEmptyStateSection } from "../sections/checkout-empty-state-section"
import { TwoStepCheckout } from "./two-step-checkout"

export function AccountCheckoutClient() {
  const { t } = useTranslate("common")
  const customerQuery = useCustomerQuery()
  const cartQuery = useCurrentCartQuery()
  const customer = customerQuery.data
  const cart = cartQuery.data

  if (customerQuery.isLoading || cartQuery.isLoading) {
    return (
      <div className="rounded-[2rem] bg-white p-8 text-center shadow-sm ring-1 ring-slate-100">
        <p className="text-sm font-bold text-slate-500">{t("cart.loading")}</p>
      </div>
    )
  }

  if (customerQuery.isError || cartQuery.isError) {
    return (
      <div className="rounded-[2rem] bg-white p-8 text-center shadow-sm ring-1 ring-slate-100">
        <p className="text-sm font-bold text-rose-600">{t("cart.loadError")}</p>
      </div>
    )
  }

  if (!customer || !cart?.items?.length) {
    return <CheckoutEmptyStateSection />
  }

  return <TwoStepCheckout cart={cart} customer={customer} />
}
