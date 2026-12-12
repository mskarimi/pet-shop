"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@components/ui"
import { t } from "@lib/i18n"
import { useCurrentCartQuery, useRefreshCartPricingMutation } from "@queries/cart"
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
  const refreshPricing = useRefreshCartPricingMutation()
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const [pricesUpdated, setPricesUpdated] = useState(false)
  const refreshedCartIdRef = useRef<string | null>(null)

  const triggerCartRefresh = useCallback(
    async (cartId: string) => {
      setRefreshError(null)
      const result = await refreshPricing.mutateAsync({ cartId })
      if (!result.ok) {
        if (result.cleared) {
          setPricesUpdated(false)
          return
        }
        setRefreshError(result.message || t("cart.refreshPricesFailed"))
        return
      }
      if (result.price_changed) {
        setPricesUpdated(true)
      }
    },
    [refreshPricing],
  )

  useEffect(() => {
    if (!cart?.id || !cart.items?.length) {
      return
    }
    if (refreshedCartIdRef.current === cart.id) {
      return
    }
    refreshedCartIdRef.current = cart.id
    void triggerCartRefresh(cart.id)
  }, [cart?.id, cart?.items?.length, triggerCartRefresh])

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
                {refreshPricing.isPending ? (
                  <p
                    role="status"
                    className="mb-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700"
                  >
                    {t("cart.refreshingPrices")}
                  </p>
                ) : null}
                {!refreshPricing.isPending && refreshError ? (
                  <div
                    role="alert"
                    className="mb-4 flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-700 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <p>{refreshError}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        if (cart?.id) {
                          void triggerCartRefresh(cart.id)
                        }
                      }}
                    >
                      {t("cart.retryRefresh")}
                    </Button>
                  </div>
                ) : null}
                {!refreshPricing.isPending && !refreshError && pricesUpdated ? (
                  <p
                    role="status"
                    className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800"
                  >
                    {t("cart.pricesUpdatedNotice")}
                  </p>
                ) : null}
                {!customer && <SignInPrompt />}
                <CartItemsSection cart={cart} />
              </div>
            </section>

            {cart.region && (
              <aside className="md:sticky md:top-24">
                <OrderSummarySection
                  cart={cart}
                  isRefreshingPrices={refreshPricing.isPending}
                  hasRefreshError={Boolean(refreshError)}
                />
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
