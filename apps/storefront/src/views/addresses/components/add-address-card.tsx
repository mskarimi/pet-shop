"use client"

import { useTranslate } from "@lib/i18n/client"
import { cn } from "@lib/utils"
import { Plus } from "@medusajs/icons"

import { ADDRESS_CARD_MIN_HEIGHT_CLASS } from "../constants"
import type { AddressRegion } from "../types"
import { AddressFormDialog } from "./address-form-dialog"

type AddAddressCardProps = {
  region: AddressRegion
}

export function AddAddressCard({ region }: AddAddressCardProps) {
  const { t } = useTranslate("common")

  return (
    <AddressFormDialog
      mode="add"
      region={region}
      trigger={
        <button
          type="button"
          className={cn(
            "group flex h-full w-full flex-col justify-between rounded-[2rem] border border-dashed border-emerald-300 bg-emerald-50/60 p-5 text-right shadow-lg shadow-emerald-950/5 transition hover:-translate-y-0.5 hover:border-emerald-500 hover:bg-emerald-50",
            ADDRESS_CARD_MIN_HEIGHT_CLASS,
          )}
          data-testid="add-address-card"
        >
          <span className="inline-grid h-14 w-14 place-items-center rounded-2xl bg-white text-emerald-600 shadow-sm transition group-hover:scale-105">
            <Plus aria-hidden="true" />
          </span>
          <span>
            <span className="block text-xl font-black text-slate-950">
              {t("addresses.empty.addTitle")}
            </span>
            <span className="mt-2 block text-sm leading-6 text-slate-600">
              {t("addresses.empty.addDescription")}
            </span>
            <span className="mt-5 inline-flex h-11 items-center justify-center rounded-full bg-emerald-600 px-5 text-sm font-semibold text-white shadow-sm transition group-hover:bg-emerald-700">
              {t("addresses.actions.add")}
            </span>
          </span>
        </button>
      }
    />
  )
}
