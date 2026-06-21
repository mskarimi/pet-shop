"use client"

import { Button, Popover, PopoverContent, PopoverTrigger } from "@components/ui"
import { t } from "@lib/i18n"
import { convertToLocale } from "@lib/util/money"
import DeleteButton from "@modules/common/components/delete-button"
import LineItemOptions from "@modules/common/components/line-item-options"
import LineItemPrice from "@modules/common/components/line-item-price"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import Thumbnail from "@views/product/components/thumbnail"
import { useCurrentCartQuery } from "@queries/cart"
import { getCartCheckoutStep } from "@views/cart/services"
import { useState } from "react"

const CART_PREVIEW_LIMIT = 4

const CartDropdown = () => {
  const [cartDropdownOpen, setCartDropdownOpen] = useState(false)
  const { data: cartState, isError, isLoading } = useCurrentCartQuery()

  const close = () => setCartDropdownOpen(false)
  const totalItems =
    cartState?.items?.reduce((acc, item) => {
      return acc + item.quantity
    }, 0) || 0

  const sortedItems = cartState?.items
    ? [...cartState.items].sort((a, b) => {
        return (a.created_at ?? "") > (b.created_at ?? "") ? -1 : 1
      })
    : []
  const previewItems = sortedItems.slice(0, CART_PREVIEW_LIMIT)
  const remainingItemsCount = Math.max(
    sortedItems.length - previewItems.length,
    0,
  )
  const subtotal = cartState?.subtotal ?? 0
  const total = cartState?.total ?? subtotal
  const checkoutStep = cartState ? getCartCheckoutStep(cartState) : "address"

  return (
    <div className="z-50 h-full">
      <Popover open={cartDropdownOpen} onOpenChange={setCartDropdownOpen}>
        <PopoverTrigger
          className="inline-flex min-h-10 items-center gap-2 rounded-2xl px-4 text-sm font-bold text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
          data-testid="nav-cart-link"
          aria-label={t("navigation.cartWithCount", { count: totalItems })}
        >
          <span>{t("navigation.cart")}</span>
          {totalItems > 0 ? (
            <span className="grid min-w-5 place-items-center rounded-full bg-emerald-600 px-1.5 text-[10px] font-black leading-5 text-white shadow-sm">
              {totalItems}
            </span>
          ) : null}
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={12}
          className="w-[calc(100vw-2rem)] max-w-[440px] overflow-hidden rounded-[2rem] p-0 ring-1 ring-slate-100"
          data-testid="nav-cart-dropdown"
        >
          {isLoading ? (
            <div className="p-6 text-center text-sm font-bold text-slate-500">
              {t("cart.loading")}
            </div>
          ) : isError ? (
            <div className="p-6 text-center text-sm font-bold text-red-600">
              {t("cart.loadError")}
            </div>
          ) : cartState && previewItems.length ? (
            <>
              <div className="max-h-[min(52vh,430px)] overflow-y-auto p-4 no-scrollbar">
                <div className="flex flex-col gap-3">
                  {previewItems.map((item) => (
                    <article
                      className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 rounded-3xl border border-slate-100 bg-white p-3"
                      key={item.id}
                      data-testid="cart-item"
                    >
                      <LocalizedClientLink
                        href={`/products/${item.product_handle}`}
                        className="block overflow-hidden rounded-2xl bg-slate-50"
                        onClick={close}
                      >
                        <Thumbnail
                          thumbnail={item.thumbnail}
                          images={item.variant?.product?.images}
                          size="square"
                          className="!w-full !rounded-2xl !bg-slate-50 !p-0 shadow-none"
                        />
                      </LocalizedClientLink>

                      <div className="flex min-w-0 flex-col gap-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <LocalizedClientLink
                              href={`/products/${item.product_handle}`}
                              data-testid="product-link"
                              onClick={close}
                            >
                              <h4 className="line-clamp-2 text-sm font-black leading-6 text-slate-950 hover:text-emerald-700">
                                {item.product_title}
                              </h4>
                            </LocalizedClientLink>
                            <LineItemOptions
                              variant={item.variant}
                              data-testid="cart-item-variant"
                              data-value={item.variant}
                            />
                          </div>
                          <div className="shrink-0 text-left">
                            <LineItemPrice
                              item={item}
                              style="tight"
                              currencyCode={cartState.currency_code}
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3 py-2">
                          <span
                            className="text-xs font-bold text-slate-500"
                            data-testid="cart-item-quantity"
                            data-value={item.quantity}
                          >
                            {t("cart.quantityWithCount", {
                              count: item.quantity,
                            })}
                          </span>
                          <DeleteButton
                            id={item.id}
                            className="text-xs font-bold"
                            data-testid="cart-item-remove-button"
                          >
                            {t("cart.remove")}
                          </DeleteButton>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>

                {remainingItemsCount > 0 && (
                  <p className="mt-3 rounded-2xl bg-emerald-50 px-4 py-3 text-center text-xs font-black text-emerald-700">
                    {t("cart.moreItems", { count: remainingItemsCount })}
                  </p>
                )}
              </div>

              <div className="border-t border-slate-100 bg-slate-50 p-4">
                <div className="mb-4 space-y-2 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
                  <div className="flex items-center justify-between gap-3 text-sm font-bold text-slate-500">
                    <span>{t("cart.subtotal")}</span>
                    <span data-testid="cart-subtotal" data-value={subtotal}>
                      {convertToLocale({
                        amount: subtotal,
                        currency_code: cartState.currency_code,
                      })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3 text-base font-black text-slate-950">
                    <span>{t("cart.total")}</span>
                    <span data-testid="cart-total" data-value={total}>
                      {convertToLocale({
                        amount: total,
                        currency_code: cartState.currency_code,
                      })}
                    </span>
                  </div>
                </div>

                <div className="grid gap-2 xsmall:grid-cols-2">
                  <Button
                    asChild
                    variant="outline"
                    size="md"
                    className="w-full"
                  >
                    <LocalizedClientLink
                      href="/cart"
                      onClick={close}
                      data-testid="go-to-cart-button"
                    >
                      {t("cart.viewCart")}
                    </LocalizedClientLink>
                  </Button>
                  <Button asChild size="md" className="w-full">
                    <LocalizedClientLink
                      href={`/account/checkout?step=${checkoutStep}`}
                      onClick={close}
                      data-testid="checkout-button"
                    >
                      {t("cart.checkout")}
                    </LocalizedClientLink>
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="grid place-items-center p-6 text-center">
              <div className="max-w-xs">
                <div className="mx-auto mb-4 grid size-20 place-items-center rounded-full bg-emerald-50 text-4xl">
                  🛒
                </div>
                <h3 className="text-xl font-black tracking-tight text-slate-950">
                  {t("cart.empty")}
                </h3>
                <p className="mt-3 text-sm font-medium leading-7 text-slate-500">
                  {t("cart.emptyDescription")}
                </p>
                <Button asChild size="md" className="mt-5 w-full">
                  <LocalizedClientLink href="/categories" onClick={close}>
                    {t("cart.exploreProducts")}
                  </LocalizedClientLink>
                </Button>
              </div>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  )
}

export default CartDropdown
