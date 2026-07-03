"use client"

import type { HttpTypes } from "@medusajs/types"

import { t } from "@lib/i18n"
import { normalizePhoneNumber } from "@lib/utils"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { useCustomerQuery } from "@queries/customers"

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
      className="inline-flex min-h-10 items-center rounded-2xl px-4 text-sm font-bold text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
      href="/account"
      data-testid="nav-account-link"
    >
      {t("navigation.loginRegister")}
    </LocalizedClientLink>
  )
}

const HeaderAccount = () => {
  const { data: customer } = useCustomerQuery()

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
