"use client"

import { cn } from "@lib/utils"
import { BookOpen, GridLayout, House, ShoppingCart, User } from "@medusajs/icons"
import type { HttpTypes } from "@medusajs/types"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { useCurrentCartQuery } from "@queries/cart"
import { useCustomerAuthState } from "@queries/customers"
import { usePathname } from "next/navigation"
import { useTranslation } from "react-i18next"

type NavigationItem = {
  href: string
  icon: typeof House
  isActive: (pathname: string) => boolean
  label: string
  testId: string
  badge?: number
}

const getCartQuantity = (cart?: HttpTypes.StoreCart | null) =>
  cart?.items?.reduce((total, item) => total + (item.quantity ?? 0), 0) ?? 0

export default function BottomNavigation() {
  const pathname = usePathname()
  const { t } = useTranslation()
  const { data: cart } = useCurrentCartQuery()
  const customer = useCustomerAuthState()

  const activePathname = pathname || "/"
  const cartQuantity = getCartQuantity(cart)
  const isCustomerLoading = customer === undefined
  const accountHref = customer ? "/account/profile" : "/account"

  const items: NavigationItem[] = [
    {
      href: "/",
      icon: House,
      isActive: (path) => path === "/",
      label: t("navigation.home"),
      testId: "bottom-nav-home-link",
    },
    {
      href: "/categories",
      icon: GridLayout,
      isActive: (path) => path === "/categories" || path.startsWith("/categories/"),
      label: t("navigation.categories"),
      testId: "bottom-nav-categories-link",
    },
    {
      href: "/blog",
      icon: BookOpen,
      isActive: (path) => path === "/blog" || path.startsWith("/blog/"),
      label: t("navigation.blog"),
      testId: "bottom-nav-blog-link",
    },
    {
      href: accountHref,
      icon: User,
      isActive: (path) => path === "/account" || path.startsWith("/account/"),
      label: isCustomerLoading || customer
        ? t("navigation.account")
        : t("navigation.loginRegister"),
      testId: "bottom-nav-account-link",
    },
    {
      href: "/cart",
      icon: ShoppingCart,
      isActive: (path) => path === "/cart" || path.startsWith("/account/checkout"),
      label: t("navigation.cart"),
      testId: "bottom-nav-cart-link",
      badge: cartQuantity > 0 ? cartQuantity : undefined,
    },
  ]

  return (
    <nav
      aria-label={t("navigation.bottomMenu")}
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-card/95 px-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-2 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-card/85 md:hidden"
      data-testid="bottom-navigation"
    >
      <ul className="mx-auto grid max-w-md grid-cols-5 gap-1" dir="rtl">
        {items.map((item) => {
          const Icon = item.icon
          const isActive = item.isActive(activePathname)

          return (
            <li key={item.href}>
              <LocalizedClientLink
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  isActive
                    ? "bg-muted text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
                data-testid={item.testId}
              >
                <span className="relative flex size-6 items-center justify-center">
                  <Icon className="size-5" aria-hidden="true" />
                  {item.badge ? (
                    <span className="absolute -right-2 -top-2 flex min-w-5 items-center justify-center rounded-full bg-secondary px-1 text-[10px] font-black leading-5 text-secondary-foreground" aria-label={t("navigation.cartWithCount", { count: item.badge })}>
                      {item.badge}
                    </span>
                  ) : null}
                </span>
                <span className="truncate">{item.label}</span>
              </LocalizedClientLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
