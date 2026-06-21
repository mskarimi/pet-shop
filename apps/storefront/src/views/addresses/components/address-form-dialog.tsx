"use client"

import { type FormEvent, useId, useState, type ReactNode } from "react"

import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Input,
} from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import type { HttpTypes } from "@medusajs/types"

import {
  useCreateAddressMutation,
  useUpdateAddressMutation,
} from "../hooks/use-address-mutations"
import type { AddressFormMode, AddressRegion } from "../types"
import { AddressSubmitButton } from "./address-submit-button"

type AddressFormDialogProps = {
  mode: AddressFormMode
  region: AddressRegion
  address?: HttpTypes.StoreCustomerAddress
  trigger: ReactNode
}

type AddressInputProps = {
  id: string
  label: string
  name: string
  autoComplete: string
  required?: boolean
  defaultValue?: string | null
  type?: string
}

function AddressInput({
  id,
  label,
  name,
  autoComplete,
  required = false,
  defaultValue,
  type = "text",
}: AddressInputProps) {
  return (
    <div className="space-y-2">
      <label className="text-sm font-semibold text-slate-800" htmlFor={id}>
        {label}
        {required ? <span className="text-rose-500"> *</span> : null}
      </label>
      <Input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        defaultValue={defaultValue ?? undefined}
        required={required}
        className="h-12 rounded-2xl border-slate-200 bg-slate-50 text-base focus-visible:ring-emerald-500"
      />
    </div>
  )
}

export function AddressFormDialog({
  mode,
  region,
  address,
  trigger,
}: AddressFormDialogProps) {
  const { t } = useTranslate("common")
  const formId = useId()
  const createAddressMutation = useCreateAddressMutation()
  const updateAddressMutation = useUpdateAddressMutation()
  const [open, setOpen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [showSuccess, setShowSuccess] = useState(false)
  const activeMutation =
    mode === "add" ? createAddressMutation : updateAddressMutation

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    setFormError(null)
    setShowSuccess(false)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)
    setShowSuccess(false)

    try {
      await activeMutation.mutateAsync(new FormData(event.currentTarget))
      setShowSuccess(true)
      setOpen(false)
    } catch (error) {
      setFormError(
        error instanceof Error && error.message
          ? error.message
          : t("addresses.form.error"),
      )
    }
  }

  const title =
    mode === "add"
      ? t("addresses.form.addTitle")
      : t("addresses.form.editTitle")

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto p-0">
        <div className="rounded-t-3xl bg-gradient-to-br from-emerald-600 via-emerald-500 to-teal-400 px-6 py-7 text-white">
          <DialogTitle className="text-2xl font-black tracking-tight">
            {title}
          </DialogTitle>
          <DialogDescription className="mt-2 text-sm leading-6 text-white/80">
            {t("addresses.form.description")}
          </DialogDescription>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6">
          {address?.id ? (
            <input type="hidden" name="addressId" value={address.id} />
          ) : null}
          <input
            type="hidden"
            name="country_code"
            value={
              address?.country_code ?? region.countries?.[0]?.iso_2 ?? "ir"
            }
          />

          <div className="grid gap-4 small:grid-cols-2">
            <AddressInput
              id={`${formId}-first-name`}
              label={t("addresses.form.firstNameLabel")}
              name="first_name"
              autoComplete="given-name"
              defaultValue={address?.first_name}
              required
            />
            <AddressInput
              id={`${formId}-last-name`}
              label={t("addresses.form.lastNameLabel")}
              name="last_name"
              autoComplete="family-name"
              defaultValue={address?.last_name}
              required
            />
          </div>

          <AddressInput
            id={`${formId}-company`}
            label={t("addresses.form.companyLabel")}
            name="company"
            autoComplete="organization"
            defaultValue={address?.company}
          />

          <AddressInput
            id={`${formId}-address-1`}
            label={t("addresses.form.address1Label")}
            name="address_1"
            autoComplete="address-line1"
            defaultValue={address?.address_1}
            required
          />

          <AddressInput
            id={`${formId}-address-2`}
            label={t("addresses.form.address2Label")}
            name="address_2"
            autoComplete="address-line2"
            defaultValue={address?.address_2}
          />

          <div className="grid gap-4 small:grid-cols-[1fr_10rem]">
            <AddressInput
              id={`${formId}-city`}
              label={t("addresses.form.cityLabel")}
              name="city"
              autoComplete="address-level2"
              defaultValue={address?.city}
              required
            />
            <AddressInput
              id={`${formId}-postal-code`}
              label={t("addresses.form.postalCodeLabel")}
              name="postal_code"
              autoComplete="postal-code"
              defaultValue={address?.postal_code}
              required
            />
          </div>

          <div className="grid gap-4 small:grid-cols-2">
            <AddressInput
              id={`${formId}-province`}
              label={t("addresses.form.provinceLabel")}
              name="province"
              autoComplete="address-level1"
              defaultValue={address?.province}
            />
            <AddressInput
              id={`${formId}-phone`}
              label={t("addresses.form.phoneLabel")}
              name="phone"
              type="tel"
              autoComplete="tel"
              defaultValue={address?.phone}
            />
          </div>

          {formError ? (
            <p
              className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600"
              role="alert"
            >
              {formError}
            </p>
          ) : null}

          {showSuccess ? (
            <p
              className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700"
              role="status"
            >
              {t("addresses.form.success")}
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-3 pt-2 small:flex-row small:items-center small:justify-between">
            <p className="text-xs leading-5 text-slate-500">
              {t("addresses.form.countryHelp")}
            </p>
            <div className="flex flex-col gap-3 small:flex-row">
              <DialogClose asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="w-full small:w-auto"
                >
                  {t("addresses.form.cancel")}
                </Button>
              </DialogClose>
              <AddressSubmitButton
                idleLabel={t("addresses.form.save")}
                pendingLabel={t("addresses.form.saving")}
                pending={activeMutation.isPending}
              />
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
