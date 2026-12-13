"use client"

import { Button, Popover, PopoverContent, PopoverTrigger } from "@components/ui"
import { t } from "@lib/i18n"
import { ArrowRightOnRectangle } from "@medusajs/icons"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import MapPin from "@modules/common/icons/map-pin"
import Package from "@modules/common/icons/package"
import User from "@modules/common/icons/user"
import Wallet from "@modules/common/icons/wallet"
import { useCustomerLogoutMutation } from "@queries/customers"
import {
  clearIntentionalLogoutRedirect,
  markIntentionalLogoutRedirect,
} from "@queries/use-session-epoch"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"

type UserAccountPopoverProps = {
  customerName: string
  customerEmail?: string | null
  customerPhone?: string | null
}

const UserAccountPopover = ({
  customerName,
  customerEmail,
  customerPhone,
}: UserAccountPopoverProps) => {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const logoutMutation = useCustomerLogoutMutation()

  const close = () => setOpen(false)
  const secondaryText = customerPhone || customerEmail

  const handleLogout = async () => {
    markIntentionalLogoutRedirect()
    try {
      const outcome = await logoutMutation.mutateAsync()
      close()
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

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className="group inline-flex min-h-10 max-w-[12rem] items-center gap-2 rounded-2xl px-3 text-right text-sm font-bold text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
        data-testid="nav-account-trigger"
        aria-label={t("account.header.openMenu", { name: customerName })}
      >
        <span
          className="grid size-7 shrink-0 place-items-center rounded-xl bg-emerald-50 text-xs font-black text-emerald-700 ring-1 ring-emerald-100"
          aria-hidden="true"
        >
          <User size={16} />
        </span>
        <span className="hidden min-w-0 flex-col leading-5 md:flex">
          <span className="truncate px-1 font-bold text-slate-900">
            {customerName}
          </span>
        </span>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={12}
        className="w-72 overflow-hidden rounded-[1.75rem] p-0 text-right"
        data-testid="nav-account-dropdown"
      >
        <div className="bg-slate-50 p-4">
          <div className="flex items-center gap-3">
            <div
              className="grid size-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-sm font-black text-emerald-700 ring-1 ring-emerald-100"
              aria-hidden="true"
            >
              <User size={22} />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-black text-slate-950">
                {customerName}
              </p>
              {secondaryText && (
                <p className="truncate text-xs font-semibold text-slate-500">
                  {secondaryText}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="grid gap-1 p-2">
          <LocalizedClientLink
            href="/account/profile"
            onClick={close}
            className="flex items-center gap-3 rounded-2xl px-3 py-3 text-sm font-bold text-slate-700 transition-colors hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            data-testid="nav-account-profile-link"
          >
            <User size={18} aria-hidden="true" />
            <span>{t("account.profile")}</span>
          </LocalizedClientLink>

          <LocalizedClientLink
            href="/account/addresses"
            onClick={close}
            className="flex items-center gap-3 rounded-2xl px-3 py-3 text-sm font-bold text-slate-700 transition-colors hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            data-testid="nav-account-addresses-link"
          >
            <MapPin size={18} aria-hidden="true" />
            <span>{t("account.addresses")}</span>
          </LocalizedClientLink>

          <LocalizedClientLink
            href="/account/orders"
            onClick={close}
            className="flex items-center gap-3 rounded-2xl px-3 py-3 text-sm font-bold text-slate-700 transition-colors hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            data-testid="nav-account-orders-link"
          >
            <Package size={18} aria-hidden="true" />
            <span>{t("account.orders")}</span>
          </LocalizedClientLink>

          <LocalizedClientLink
            href="/account/wallet"
            onClick={close}
            className="flex items-center gap-3 rounded-2xl px-3 py-3 text-sm font-bold text-slate-700 transition-colors hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            data-testid="nav-account-wallet-link"
          >
            <Wallet size={18} aria-hidden="true" />
            <span>{t("account.wallet")}</span>
          </LocalizedClientLink>
        </div>

        <div className="border-t border-slate-100 p-2">
          <Button
            type="button"
            variant="ghost"
            size="md"
            className="w-full justify-start rounded-2xl px-3 text-sm font-bold text-slate-700 hover:text-red-600"
            onClick={handleLogout}
            disabled={logoutMutation.isPending}
            data-testid="nav-account-logout-button"
          >
            <ArrowRightOnRectangle aria-hidden="true" />
            <span>
              {logoutMutation.isPending
                ? t("account.header.loggingOut")
                : t("account.logout")}
            </span>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

export default UserAccountPopover
