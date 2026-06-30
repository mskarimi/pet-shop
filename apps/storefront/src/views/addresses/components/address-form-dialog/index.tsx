"use client"

import { useEffect, useMemo, useState } from "react"
import { useForm } from "react-hook-form"

import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@components/ui"
import { Form } from "@components/ui/form"
import { useTranslate } from "@lib/i18n/client"

import {
  useCreateAddressMutation,
  useUpdateAddressMutation,
} from "../../hooks/use-address-mutations"
import { AddressSubmitButton } from "../address-submit-button"
import { AddressInput } from "./address-input"
import { AddressLocationFields } from "./address-location-fields"
import {
  type AddressFormValues,
  createAddressFormResolver,
  createAddressFormSchema,
} from "./schema"
import type { AddressFormDialogProps } from "./types"
import { useAddressLocationSelection } from "./use-address-location-selection"

const createAddressFormData = (values: AddressFormValues) => {
  const formData = new FormData()

  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined) {
      formData.set(key, value)
    }
  })

  return formData
}

export function AddressFormDialog({
  mode,
  region,
  address,
  trigger,
}: AddressFormDialogProps) {
  const { t } = useTranslate("common")
  const createAddressMutation = useCreateAddressMutation()
  const updateAddressMutation = useUpdateAddressMutation()
  const [open, setOpen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [showSuccess, setShowSuccess] = useState(false)
  const activeMutation =
    mode === "add" ? createAddressMutation : updateAddressMutation
  const locationSelection = useAddressLocationSelection({
    address,
    mode,
    open,
    onChange: () => setFormError(null),
  })
  const defaultValues = useMemo<AddressFormValues>(
    () => ({
      addressId: address?.id,
      country_code:
        address?.country_code ?? region.countries?.[0]?.iso_2 ?? "ir",
      company: address?.company ?? "",
      first_name: address?.first_name ?? "",
      last_name: address?.last_name ?? "",
      province: "",
      city: "",
      address_1: address?.address_1 ?? "",
      address_2: address?.address_2 ?? "",
      phone: address?.phone ?? "",
      postal_code: address?.postal_code ?? "",
    }),
    [address, region.countries],
  )
  const addressFormSchema = useMemo(() => createAddressFormSchema(t), [t])
  const addressFormResolver = useMemo(
    () => createAddressFormResolver(addressFormSchema),
    [addressFormSchema],
  )
  const form = useForm<AddressFormValues>({
    defaultValues,
    resolver: addressFormResolver,
    reValidateMode: "onChange",
  })
  const {
    control,
    formState: { isSubmitted },
    handleSubmit: submitForm,
    reset,
    setValue,
  } = form

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    setFormError(null)
    setShowSuccess(false)

    if (nextOpen) {
      reset(defaultValues)
      locationSelection.reset()
    }
  }

  useEffect(() => {
    setValue("province", locationSelection.selectedProvince?.name ?? "")
  }, [isSubmitted, locationSelection.selectedProvince, setValue])

  useEffect(() => {
    setValue("city", locationSelection.selectedCity?.name ?? "")
  }, [isSubmitted, locationSelection.selectedCity, setValue])

  const handleSubmit = async (values: AddressFormValues) => {
    setFormError(null)
    setShowSuccess(false)

    try {
      const provinceName =
        locationSelection.selectedProvince?.name ?? values.province
      const cityName = locationSelection.selectedCity?.name ?? values.city

      await activeMutation.mutateAsync(
        createAddressFormData({
          ...values,
          province: provinceName,
          city: cityName,
        }),
      )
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

        <Form {...form}>
          <form
            onSubmit={submitForm(handleSubmit)}
            className="space-y-5 p-6"
            noValidate
          >
            <div className="grid gap-4 small:grid-cols-2">
              <AddressInput
                control={control}
                label={t("addresses.form.firstNameLabel")}
                name="first_name"
                autoComplete="given-name"
                required
              />
              <AddressInput
                control={control}
                label={t("addresses.form.lastNameLabel")}
                name="last_name"
                autoComplete="family-name"
                required
              />
            </div>

            <AddressLocationFields
              control={control}
              mode={mode}
              t={t}
              provincesQuery={locationSelection.provincesQuery}
              citiesQuery={locationSelection.citiesQuery}
              provinces={locationSelection.provinces}
              cities={locationSelection.cities}
              selectedProvince={locationSelection.selectedProvince}
              selectedCity={locationSelection.selectedCity}
              selectedProvinceCode={locationSelection.selectedProvinceCode}
              provinceHydrated={locationSelection.provinceHydrated}
              cityHydrated={locationSelection.cityHydrated}
              onProvinceChange={(province) => {
                setValue("city", "")
                locationSelection.handleProvinceChange(province)
              }}
              onCityChange={locationSelection.handleCityChange}
            />

            <AddressInput
              control={control}
              label={t("addresses.form.address1Label")}
              name="address_1"
              autoComplete="address-line1"
              required
            />

            <AddressInput
              control={control}
              label={t("addresses.form.address2Label")}
              name="address_2"
              autoComplete="address-line2"
            />

            <div className="grid gap-4 small:grid-cols-[1fr_10rem]">
              <AddressInput
                control={control}
                label={t("addresses.form.phoneLabel")}
                name="phone"
                type="tel"
                autoComplete="tel"
                required
                numerical
              />
              <AddressInput
                control={control}
                label={t("addresses.form.postalCodeLabel")}
                name="postal_code"
                autoComplete="postal-code"
                required
                numerical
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

            <div className="flex flex-col gap-3 md:flex-row md:justify-end">
              <DialogClose asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="w-full md:w-auto"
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
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
