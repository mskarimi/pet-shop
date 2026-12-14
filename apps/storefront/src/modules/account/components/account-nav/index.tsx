"use client"

import type { ComponentType } from "react"
import { useMemo, useSyncExternalStore } from "react"

import { Button } from "@components/ui"
import {
  useCustomerAuthState,
  useCustomerLogoutMutation,
} from "@queries/customers"
import {
  clearIntentionalLogoutRedirect,
  markIntentionalLogoutRedirect,
} from "@queries/use-session-epoch"
import { t } from "@lib/i18n"
import { cn, normalizePhoneNumber } from "@lib/utils"
import { ArrowRightOnRectangle } from "@medusajs/icons"
import type { HttpTypes } from "@medusajs/types"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import MapPin from "@modules/common/icons/map-pin"
import Package from "@modules/common/icons/package"
import User from "@modules/common/icons/user"
import Wallet from "@modules/common/icons/wallet"
import { usePathname, useRouter } from "next/navigation"
import { toast } from "sonner"

const ACCOUNT_ROUTES = [
  {
    href: "/account/profile",
    label: t("account.profile"),
    description: t("account.nav.profileDescription"),
    icon: User,
    testId: "profile-link",
  },
  {
    href: "/account/addresses",
    label: t("account.addresses"),
    description: t("account.nav.addressesDescription"),
    icon: MapPin,
    testId: "addresses-link",
  },
  {
    href: "/account/orders",
    label: t("account.orders"),
    description: t("account.nav.ordersDescription"),
    icon: Package,
    testId: "orders-link",
  },
  {
    href: "/account/wallet",
    label: t("account.wallet"),
    description: t("account.nav.walletDescription"),
    icon: Wallet,
    testId: "wallet-link",
  },
] as const

type AccountRoute = (typeof ACCOUNT_ROUTES)[number]

type IconComponent = ComponentType<{
  size?: number | string
  className?: string
}>

const isAccountRouteActive = (route: string, href: AccountRoute["href"]) => {
  return route === href || route.startsWith(`${href}/`)
}

const getCustomerDisplayName = (customer?: HttpTypes.StoreCustomer | null) => {
  const fullName = [customer?.first_name, customer?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim()

  return (
    fullName ||
    normalizePhoneNumber(customer?.phone) ||
    customer?.email ||
    t("navigation.account")
  )
}

const subscribeToHydration = () => () => {}
const getClientHydrationSnapshot = () => true
const getServerHydrationSnapshot = () => false

const AccountNav = () => {
  const route = usePathname()
  const router = useRouter()
  const customer = useCustomerAuthState()
  const logoutMutation = useCustomerLogoutMutation()
  // The browser's shared customer query can resolve before this nav hydrates.
  const isHydrated = useSyncExternalStore(
    subscribeToHydration,
    getClientHydrationSnapshot,
    getServerHydrationSnapshot,
  )
  const isCustomerLoading = !isHydrated || customer === undefined

  const customerName = useMemo(
    () => getCustomerDisplayName(customer),
    [customer],
  )
  const secondaryText = normalizePhoneNumber(customer?.phone) || customer?.email
  const handleLogout = async () => {
    markIntentionalLogoutRedirect()
    try {
      const outcome = await logoutMutation.mutateAsync()
      if (outcome.status === "already_signed_out") {
        window.location.replace("/account")
        return
      }
      router.replace("/account")
    } catch {
      clearIntentionalLogoutRedirect()
      toast.error(t("account.header.logoutFailed"))
    }
  }

  if (route === "/account/checkout") {
    return null
  }

  return (
    <nav aria-label={t("account.nav.ariaLabel")} className="w-full">
      <div
        className="small:hidden mt-7 small:mt-0"
        data-testid="mobile-account-nav"
      >
        <div className="overflow-hidden rounded-[1.75rem] border border-slate-200 bg-white shadow-sm">
          <AccountNavHeader
            customerName={customerName}
            secondaryText={secondaryText}
            isLoading={isCustomerLoading}
            compact
          />
          <MobileAccountNavList
            route={route}
            onLogout={handleLogout}
            isPending={logoutMutation.isPending}
          />
        </div>
      </div>

      <div className="hidden small:block" data-testid="account-nav">
        <div className="overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-sm ring-1 ring-black/[0.02]">
          <AccountNavHeader
            customerName={customerName}
            secondaryText={secondaryText}
            isLoading={isCustomerLoading}
          />

          <div className="border-t border-slate-100 p-3">
            <ul className="flex flex-col gap-1">
              {ACCOUNT_ROUTES.map((item) => (
                <li key={item.href}>
                  <AccountNavLink item={item} route={route} />
                </li>
              ))}
            </ul>
          </div>

          <div className="border-t border-slate-100 p-3">
            <Button
              type="button"
              variant="ghost"
              size="md"
              className="w-full justify-start rounded-2xl px-3 font-bold text-slate-600 hover:bg-red-50 hover:text-red-600"
              onClick={handleLogout}
              disabled={logoutMutation.isPending}
              data-testid="logout-button"
            >
              <ArrowRightOnRectangle aria-hidden="true" />
              <span>
                {logoutMutation.isPending
                  ? t("account.header.loggingOut")
                  : t("account.logout")}
              </span>
            </Button>
          </div>
        </div>
      </div>
    </nav>
  )
}

type AccountNavHeaderProps = {
  customerName: string
  secondaryText?: string | null
  isLoading?: boolean
  compact?: boolean
}

const AccountNavHeader = ({
  customerName,
  secondaryText,
  isLoading = false,
  compact = false,
}: AccountNavHeaderProps) => {
  return (
    <div
      className={cn(
        "relative overflow-hidden bg-gradient-to-br from-emerald-50 via-white to-teal-50",
        compact ? "p-5" : "p-6",
      )}
    >
      <div className="absolute -left-10 -top-10 size-28 rounded-full bg-emerald-100/70" />
      <div className="absolute -bottom-12 right-8 size-24 rounded-full bg-teal-100/60" />
      <div className="relative flex items-center gap-3">
        <div className="w-full min-w-0">
          {isLoading ? (
            <div aria-hidden="true" className="space-y-2 py-1">
              <span className="block h-3 w-20 rounded-full bg-emerald-100" />
              <span className="block h-5 w-32 rounded-full bg-slate-200" />
              <span className="block h-3 w-44 rounded-full bg-slate-100" />
            </div>
          ) : (
            <>
              <p className="text-xs font-black text-emerald-700">
                {t("account.nav.greeting")}
              </p>
              <h3 className="truncate text-lg font-black tracking-tight text-slate-950">
                {customerName}
              </h3>
              <p className="truncate text-xs font-semibold text-slate-500">
                {secondaryText || t("account.nav.subtitle")}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

type MobileAccountNavListProps = {
  route: string
  onLogout: () => void
  isPending: boolean
}

const MobileAccountNavList = ({
  route,
  onLogout,
  isPending,
}: MobileAccountNavListProps) => {
  return (
    <div className="border-t border-slate-100 py-3" dir="rtl">
      <ul className="no-scrollbar flex w-full snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain px-3">
        {ACCOUNT_ROUTES.map((item) => (
          <li key={item.href} className="shrink-0 snap-start">
            <MobileNavLink item={item} route={route} />
          </li>
        ))}
        <li className="shrink-0 snap-start">
          <MobileLogoutButton onLogout={onLogout} isPending={isPending} />
        </li>
      </ul>
    </div>
  )
}

type MobileNavLinkProps = {
  item: AccountRoute
  route: string
}

const MobileNavLink = ({ item, route }: MobileNavLinkProps) => {
  const Icon = item.icon as IconComponent
  const active = isAccountRouteActive(route, item.href)

  return (
    <LocalizedClientLink
      href={item.href}
      className={cn(
        "group flex min-w-[9.5rem] items-center gap-2 rounded-2xl border px-3 py-3 text-sm font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600",
        active
          ? "border-emerald-200 bg-emerald-50 text-emerald-700 shadow-sm shadow-emerald-100"
          : "border-slate-100 bg-slate-50 text-slate-700 hover:border-slate-200 hover:bg-white hover:text-slate-950",
      )}
      aria-current={active ? "page" : undefined}
      data-testid={item.testId}
    >
      <span
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-xl transition-colors",
          active ? "bg-white" : "bg-white group-hover:bg-slate-100",
        )}
        aria-hidden="true"
      >
        <Icon size={18} />
      </span>
      <span className="truncate">{item.label}</span>
    </LocalizedClientLink>
  )
}

type MobileLogoutButtonProps = {
  onLogout: () => void
  isPending: boolean
}

const MobileLogoutButton = ({
  onLogout,
  isPending,
}: MobileLogoutButtonProps) => {
  return (
    <button
      type="button"
      className="group flex min-w-[9.5rem] items-center gap-2 rounded-2xl border border-slate-100 bg-slate-50 px-3 py-3 text-right text-sm font-black text-slate-700 transition-colors hover:border-red-100 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:pointer-events-none disabled:opacity-60"
      onClick={onLogout}
      disabled={isPending}
      data-testid="logout-button"
    >
      <span
        className="grid size-9 shrink-0 place-items-center rounded-xl bg-white transition-colors group-hover:bg-white"
        aria-hidden="true"
      >
        <ArrowRightOnRectangle />
      </span>
      <span className="truncate">
        {isPending ? t("account.header.loggingOut") : t("account.logout")}
      </span>
    </button>
  )
}

type AccountNavLinkProps = {
  item: AccountRoute
  route: string
}

const AccountNavLink = ({ item, route }: AccountNavLinkProps) => {
  const active = isAccountRouteActive(route, item.href)
  const Icon = item.icon as IconComponent

  return (
    <LocalizedClientLink
      href={item.href}
      className={cn(
        "group flex items-center gap-3 rounded-2xl px-3 py-3 text-sm font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600",
        active
          ? "bg-emerald-50 text-emerald-700 shadow-sm shadow-emerald-100"
          : "text-slate-600 hover:bg-slate-50 hover:text-slate-950",
      )}
      aria-current={active ? "page" : undefined}
      data-testid={item.testId}
    >
      <span
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-xl transition-colors",
          active ? "bg-white" : "bg-slate-100 group-hover:bg-white",
        )}
        aria-hidden="true"
      >
        <Icon size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block">{item.label}</span>
        <span className="block truncate text-xs font-medium text-slate-500">
          {item.description}
        </span>
      </span>
    </LocalizedClientLink>
  )
}

export default AccountNav
