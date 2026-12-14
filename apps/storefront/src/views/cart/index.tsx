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

type CartPricingState = { cartId: string } & (
  | { status: "pending" }
  | { status: "ready"; pricesUpdated: boolean }
  | { status: "failed"; message: string }
)

export function CartView() {
  const {
    data: cart,
    isLoading: isCartLoading,
    isError: isCartError,
  } = useCurrentCartQuery()
  const { data: customer } = useCustomerQuery()
  const { mutateAsync: refreshPricing } = useRefreshCartPricingMutation()
  // The mutation observer can detach during the route's initial Strict Mode
  // effect replay. Use the request result to decide when checkout is ready.
  const [pricing, setPricing] = useState<CartPricingState | null>(null)
  const refreshRequestRef = useRef<{ cartId: string } | null>(null)
  const cartId = cart?.items?.length ? cart.id : undefined
  const currentPricing = pricing?.cartId === cartId ? pricing : null

  const triggerCartRefresh = useCallback(
    async (cartId: string) => {
      const request = { cartId }
      refreshRequestRef.current = request
      setPricing({ cartId, status: "pending" })

      let nextPricing: CartPricingState
      try {
        const result = await refreshPricing({
          cartId,
          isCurrentRequest: () => refreshRequestRef.current === request,
        })
        if (!result.ok && result.cleared) return

        nextPricing = result.ok
          ? { cartId, status: "ready", pricesUpdated: result.price_changed }
          : {
              cartId,
              status: "failed",
              message: result.message || t("cart.refreshPricesFailed"),
            }
      } catch {
        nextPricing = {
          cartId,
          status: "failed",
          message: t("cart.refreshPricesFailed"),
        }
      }

      if (refreshRequestRef.current === request) {
        setPricing(nextPricing)
      }
    },
    [refreshPricing],
  )

  useEffect(() => {
    if (!cartId) {
      refreshRequestRef.current = null
      return
    }

    if (refreshRequestRef.current?.cartId !== cartId) {
      void triggerCartRefresh(cartId)
    }
  }, [cartId, triggerCartRefresh])

  const itemCount =
    cart?.items?.reduce((total, item) => total + item.quantity, 0) ?? 0

  if (isCartLoading) {
    return <CartLoadingSection />
  }

  if (isCartError) {
    return (
      <main className="bg-slate-50 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-8 md:py-12">
        <div className="content-container px-3 sm:px-6" data-testid="cart-container">
          <EmptyCartMessage />
        </div>
      </main>
    )
  }

  return (
    <main className="bg-slate-50 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-8 md:py-12">
      <div className="content-container px-3 sm:px-6" data-testid="cart-container">
        {cart?.items?.length ? (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_clamp(20rem,28vw,23.75rem)] lg:items-start lg:gap-8">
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

              <div className="p-3 sm:p-5 lg:p-6">
                {currentPricing?.status === "failed" ? (
                  <div
                    role="alert"
                    className="mb-4 flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-700 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <p>{currentPricing.message}</p>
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
                {currentPricing?.status === "ready" && currentPricing.pricesUpdated ? (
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
              <aside className="min-w-0 lg:sticky lg:top-24">
                <OrderSummarySection
                  cart={cart}
                  checkoutDisabled={
                    !customer || currentPricing?.status !== "ready"
                  }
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
