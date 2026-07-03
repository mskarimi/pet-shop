"use client"

import { t } from "@lib/i18n"
import { useCurrentCartQuery } from "@queries/cart"
import { useCustomerQuery } from "@queries/customers"
import { EmptyCartMessage } from "./components/empty-cart-message"
import { SignInPrompt } from "./components/sign-in-prompt"
import { CartItemsSection } from "./sections/cart-items-section"
import { OrderSummarySection } from "./sections/order-summary-section"
import { CartLoadingSection } from "./sections/cart-loading-section"

export function CartView() {
  const {
    data: cart,
    isLoading: isCartLoading,
    isError: isCartError,
  } = useCurrentCartQuery()
  const { data: customer } = useCustomerQuery()

  const itemCount =
    cart?.items?.reduce((total, item) => total + item.quantity, 0) ?? 0

  if (isCartLoading) {
    return <CartLoadingSection />
  }

  if (isCartError) {
    return (
      <main className="bg-slate-50 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-8 md:py-12">
        <div className="content-container" data-testid="cart-container">
          <EmptyCartMessage />
        </div>
      </main>
    )
  }

  return (
    <main className="bg-slate-50 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-8 md:py-12">
      <div className="content-container" data-testid="cart-container">
        {cart?.items?.length ? (
          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_380px] md:items-start lg:gap-8">
            <section className="overflow-hidden rounded-[2rem] bg-white shadow-sm ring-1 ring-slate-100">
              <div className="border-b border-slate-100 bg-gradient-to-l from-emerald-50 via-white to-white p-5 md:p-7">
                <p className="mb-2 text-xs font-black uppercase tracking-[0.22em] text-emerald-600">
                  {t("cart.eyebrow")}
                </p>
                <div className="flex flex-col gap-3 xsmall:flex-row xsmall:items-end xsmall:justify-between">
                  <div>
                    <h1 className="text-2xl font-black tracking-tight text-slate-950 md:text-4xl">
                      {t("cart.title")}
                    </h1>
                    <p className="mt-2 text-sm font-medium leading-6 text-slate-500">
                      {t("cart.itemCount", { count: itemCount })}
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-4 md:p-6">
                {!customer && <SignInPrompt />}
                <CartItemsSection cart={cart} />
              </div>
            </section>

            {cart.region && (
              <aside className="md:sticky md:top-24">
                <OrderSummarySection cart={cart} />
              </aside>
            )}
          </div>
        ) : (
          <EmptyCartMessage />
        )}
      </div>
    </main>
  )
}
