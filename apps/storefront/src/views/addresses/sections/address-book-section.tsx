"use client"

import { MapPin } from "@medusajs/icons"
import { useSyncExternalStore } from "react"

import { useTranslate } from "@lib/i18n/client"
import { useCustomerAuthState } from "@queries/customers"
import { useIranRegionQuery } from "@queries/regions"

import { AddAddressCard } from "@views/addresses/components"
import { AddressCard } from "../components/address-card"

const subscribeToHydration = () => () => {}
const getClientHydrationSnapshot = () => true
const getServerHydrationSnapshot = () => false

export function AddressBookSection() {
  const { t } = useTranslate("common")
  const customer = useCustomerAuthState()
  const { data: region } = useIranRegionQuery()

  const isHydrated = useSyncExternalStore(
    subscribeToHydration,
    getClientHydrationSnapshot,
    getServerHydrationSnapshot,
  )

  if (!isHydrated || customer === undefined) {
    return (
      <section aria-hidden="true" className="space-y-6 md:px-6">
        <div className="h-48 rounded-[2rem] bg-emerald-100" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="min-h-[18rem] rounded-[2rem] bg-slate-100" />
          <div className="min-h-[18rem] rounded-[2rem] bg-slate-100" />
        </div>
      </section>
    )
  }

  if (!customer || !region) {
    return null
  }

  const addresses = customer.addresses ?? []

  return (
    <section
      className="space-y-6 md:px-6"
      aria-labelledby="addresses-section-title"
    >
      <div className="rounded-[2rem] border border-emerald-100 bg-gradient-to-br from-emerald-600 via-emerald-500 to-teal-400 p-6 text-white shadow-xl shadow-emerald-950/10 md:p-8">
        <div className="mt-3 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1
              id="addresses-section-title"
              className="text-3xl font-black tracking-tight md:text-4xl"
            >
              {t("addresses.title")}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-white/80 md:text-base">
              {t("addresses.description")}
            </p>
          </div>
          <div className="rounded-2xl bg-white/15 px-4 py-3 text-sm font-semibold text-white/90 ring-1 ring-white/20 backdrop-blur">
            {t("addresses.summary", { count: addresses.length })}
          </div>
        </div>
      </div>

      {addresses.length ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <AddAddressCard region={region} />
          {addresses.map((address) => (
            <AddressCard key={address.id} address={address} region={region} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <AddAddressCard region={region} />
          <div className="flex min-h-[18rem] flex-col items-center justify-center rounded-[2rem] border border-slate-200 bg-white p-8 text-center shadow-lg shadow-slate-950/5">
            <div
              className="mb-4 grid h-16 w-16 place-items-center rounded-3xl bg-slate-100 text-3xl"
              aria-hidden="true"
            >
              <MapPin className="size-7 text-green-700" />
            </div>
            <h2 className="text-xl font-black text-slate-950">
              {t("addresses.empty.title")}
            </h2>
            <p className="mt-3 max-w-sm text-sm leading-6 text-slate-600">
              {t("addresses.empty.description")}
            </p>
          </div>
        </div>
      )}
    </section>
  )
}
