"use client"

import { type KeyboardEvent, type ReactNode, useState } from "react"

import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { cn } from "@lib/utils"
import { PencilSquare, Trash } from "@medusajs/icons"
import type { HttpTypes } from "@medusajs/types"

import { ADDRESS_CARD_MIN_HEIGHT_CLASS } from "../constants"
import { useDeleteAddressMutation } from "../hooks/use-address-mutations"
import type { AddressRegion } from "../types"
import { getAddressFullName } from "../utils"
import { AddressFormDialog } from "./address-form-dialog"

type AddressCardProps = {
  address: HttpTypes.StoreCustomerAddress
  region: AddressRegion
  label?: ReactNode
  selected?: boolean
  selectable?: boolean
  disableHoverElevation?: boolean
  showDelete?: boolean
  onSelect?: () => void
}

type AddressRowItem = {
  label: string
  value?: string | null
  dir?: "ltr" | "rtl"
}

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message) {
    return error.message
  }

  return fallback
}

export function AddressCard(props: AddressCardProps) {
  const {
    address,
    region,
    label,
    selected = false,
    selectable = false,
    disableHoverElevation = false,
    showDelete = true,
    onSelect,
  } = props
  const { t } = useTranslate("common")
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deleteAddressMutation = useDeleteAddressMutation()
  const fullName = getAddressFullName(address)
  const streetAddress = [address.address_1, address.address_2]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join("، ")
  const addressRows: AddressRowItem[][] = [
    [
      {
        label: t("addresses.card.address"),
        value: streetAddress,
      },
    ],
    [
      {
        label: t("addresses.card.province"),
        value: address.province,
      },
      {
        label: t("addresses.card.city"),
        value: address.city,
      },
    ],
    [
      {
        label: t("addresses.card.phone"),
        value: address.phone,
        dir: "ltr" as const,
      },
      {
        label: t("addresses.card.postalCode"),
        value: address.postal_code,
        dir: "ltr" as const,
      },
    ],
  ]
    .map((row) => row.filter(({ value }) => value?.trim()))
    .filter((row) => row.length)

  const handleDelete = async () => {
    setDeleteError(null)

    try {
      await deleteAddressMutation.mutateAsync(address.id)
    } catch (error) {
      setDeleteError(getErrorMessage(error, t("addresses.delete.error")))
    }
  }

  const handleSelect = () => {
    if (selectable) {
      onSelect?.()
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!selectable) {
      return
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      onSelect?.()
    }
  }

  return (
    <article
      className={cn(
        "flex h-full flex-col rounded-[2rem] border bg-white p-5 shadow-lg shadow-slate-950/5 transition hover:border-emerald-200",
        !disableHoverElevation &&
          "hover:-translate-y-0.5 hover:shadow-emerald-950/10",
        selected
          ? "border-emerald-500 ring-2 ring-emerald-100"
          : "border-slate-200",
        selectable && "cursor-pointer",
        ADDRESS_CARD_MIN_HEIGHT_CLASS,
      )}
      data-testid="address-card"
      role={selectable ? "radio" : undefined}
      aria-checked={selectable ? selected : undefined}
      tabIndex={selectable ? 0 : undefined}
      onClick={handleSelect}
      onKeyDown={handleKeyDown}
    >
      {selectable ? (
        <input
          className="sr-only hidden"
          type="radio"
          name="checkout-address"
          checked={selected}
          onChange={handleSelect}
        />
      ) : null}

      <div>
        <header className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <h2 className="text-xl font-black text-slate-950">
              {fullName || t("addresses.card.unnamed")}
            </h2>
            {label && (
              <span className="inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                {label}
              </span>
            )}
          </div>
          <div
            className="flex shrink-0 items-center gap-1"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <AddressFormDialog
              mode="edit"
              region={region}
              address={address}
              trigger={
                <Button
                  type="button"
                  variant="ghost"
                  aria-label={t("addresses.actions.edit")}
                  title={t("addresses.actions.edit")}
                  className="size-10 rounded-full p-0 text-emerald-700 hover:bg-emerald-50"
                >
                  <PencilSquare aria-hidden="true" />
                </Button>
              }
            />

            {showDelete ? (
              <Dialog>
                <DialogTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={t("addresses.actions.delete")}
                    title={t("addresses.actions.delete")}
                    className="size-10 rounded-full p-0 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash aria-hidden="true" />
                  </Button>
                </DialogTrigger>
                <DialogContent dir="rtl">
                  <DialogTitle className="text-xl font-black text-slate-950">
                    {t("addresses.delete.title")}
                  </DialogTitle>
                  <DialogDescription className="mt-2 text-sm leading-6 text-slate-600">
                    {t("addresses.delete.description")}
                  </DialogDescription>
                  <div className="mt-6 flex flex-col-reverse gap-3 small:flex-row small:justify-end">
                    <DialogClose asChild>
                      <Button type="button" variant="outline">
                        {t("addresses.delete.cancel")}
                      </Button>
                    </DialogClose>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={deleteAddressMutation.isPending}
                      onClick={handleDelete}
                    >
                      {deleteAddressMutation.isPending
                        ? t("addresses.delete.deleting")
                        : t("addresses.delete.confirm")}
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            ) : null}
          </div>
        </header>

        <div className="grid gap-3 text-sm leading-6 text-slate-600">
          {addressRows.map((row) => (
            <div
              key={row.map(({ label }) => label).join("-")}
              className={cn(
                "grid gap-3",
                row.length > 1 && "grid-cols-2",
              )}
            >
              {row.map((item) => (
                <div key={item.label} className="space-y-1">
                  <span className="block text-xs font-bold text-slate-400">
                    {item.label}
                  </span>
                  <span
                    dir={item.dir}
                    className="block text-right font-semibold text-slate-700"
                  >
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      {deleteError ? (
        <p
          className="mt-5 rounded-2xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600"
          role="alert"
        >
          {deleteError}
        </p>
      ) : null}
    </article>
  )
}
