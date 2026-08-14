"use client"

import type { HttpTypes } from "@medusajs/types"

import { t } from "@lib/i18n"
import { normalizePhoneNumber } from "@lib/utils"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { useCustomerAuthState } from "@queries/customers"
import User from "@modules/common/icons/user"

import UserAccountPopover from "./user-account-popover"

const getCustomerDisplayName = (customer: HttpTypes.StoreCustomer) => {
  const fullName = [customer.first_name, customer.last_name]
    .filter(Boolean)
    .join(" ")
    .trim()

  return (
    fullName ||
    normalizePhoneNumber(customer.phone) ||
    customer.email ||
    t("navigation.account")
  )
}

export const GuestAccountLink = () => {
  return (
    <LocalizedClientLink
      className="inline-flex min-h-10 items-center rounded-2xl px-4 text-sm font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      href="/account"
      data-testid="nav-account-link"
    >
      {t("navigation.loginRegister")}
    </LocalizedClientLink>
  )
}

const HeaderAccountPlaceholder = () => (
  <div
    aria-hidden="true"
    className="inline-flex min-h-10 w-36 items-center gap-2 rounded-2xl px-3"
    data-testid="nav-account-placeholder"
  >
    <span className="grid size-7 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
      <User size={16} />
    </span>
    <span className="h-3 w-20 rounded-full bg-muted" />
  </div>
)

const HeaderAccount = () => {
  const customer = useCustomerAuthState()

  if (customer === undefined) {
    return <HeaderAccountPlaceholder />
  }

  if (!customer) {
    return <GuestAccountLink />
  }

  return (
    <UserAccountPopover
      customerName={getCustomerDisplayName(customer)}
      customerEmail={customer.email}
      customerPhone={normalizePhoneNumber(customer.phone)}
    />
  )
}

export default HeaderAccount
