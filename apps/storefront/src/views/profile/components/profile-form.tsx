"use client"

import { UIEventHandler, useEffect, useMemo, useState, useSyncExternalStore } from "react"

import { Button, Input } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { cn, getMutationErrorMessage } from "@lib/utils"
import { useCustomerAuthState } from "@queries/customers"

import { PROFILE_NAME_MAX_LENGTH } from "../constants"
import { useUpdateProfileMutation } from "../hooks/use-update-profile"
import type { ProfileFormValues } from "../types"
import { getProfileDisplayName } from "../utils"

const subscribeToHydration = () => () => {}
const getClientHydrationSnapshot = () => true
const getServerHydrationSnapshot = () => false

export function ProfileForm() {
  const { t } = useTranslate("common")
  // Other account components can populate the shared cache before this form hydrates.
  const isHydrated = useSyncExternalStore(
    subscribeToHydration,
    getClientHydrationSnapshot,
    getServerHydrationSnapshot,
  )
  const customer = useCustomerAuthState()
  const updateProfileMutation = useUpdateProfileMutation()
  const [values, setValues] = useState<ProfileFormValues>({
    first_name: customer?.first_name || "",
    last_name: customer?.last_name || "",
  })
  const [formError, setFormError] = useState<string | null>(null)
  const [showSuccess, setShowSuccess] = useState(false)

  const initialValues = useMemo<ProfileFormValues>(
    () => ({
      first_name: customer?.first_name ?? "",
      last_name: customer?.last_name ?? "",
    }),
    [customer?.first_name, customer?.last_name],
  )

  useEffect(() => {
    setValues(initialValues)
  }, [initialValues])

  const isDirty =
    values.first_name.trim() !== initialValues.first_name.trim() ||
    values.last_name.trim() !== initialValues.last_name.trim()
  const isPending = updateProfileMutation.isPending

  if (!isHydrated || customer === undefined) {
    return (
      <div
        aria-hidden="true"
        className="min-h-[31rem] overflow-hidden rounded-[2rem] border border-emerald-100 bg-white shadow-xl shadow-emerald-950/5"
      >
        <div className="h-48 bg-emerald-100" />
        <div className="space-y-6 p-5 small:p-8">
          <div className="grid gap-5 small:grid-cols-2">
            <div className="h-12 rounded-2xl bg-slate-100" />
            <div className="h-12 rounded-2xl bg-slate-100" />
          </div>
          <div className="h-12 rounded-2xl bg-slate-100" />
        </div>
      </div>
    )
  }

  if (!customer) {
    return null
  }

  const displayName = getProfileDisplayName(customer)

  const updateField = (field: keyof ProfileFormValues, value: string) => {
    setValues((current) => ({ ...current, [field]: value }))
    setFormError(null)
    setShowSuccess(false)
    updateProfileMutation.reset()
  }

  const handleSubmit: UIEventHandler<HTMLFormElement> = async (event) => {
    event.preventDefault()
    setFormError(null)
    setShowSuccess(false)

    if (!values.first_name.trim() || !values.last_name.trim()) {
      setFormError(t("profile.form.errors.requiredName"))
      return
    }

    try {
      await updateProfileMutation.mutateAsync(values)
      setShowSuccess(true)
    } catch (error) {
      setFormError(
        getMutationErrorMessage(error, t("profile.form.errors.updateFailed")),
      )
    }
  }

  return (
    <form
      className="overflow-hidden rounded-[2rem] border border-emerald-100 bg-white shadow-xl shadow-emerald-950/5"
      onSubmit={handleSubmit}
      data-testid="profile-form"
      noValidate
    >
      <div className="bg-gradient-to-br from-emerald-600 via-emerald-500 to-teal-400 px-5 py-8 text-white small:px-8">
        <div className="flex flex-col gap-5 small:flex-row small:items-center small:justify-between">
          <div className="flex items-center gap-4">
            <div>
              <h2 className="mt-2 text-2xl font-black tracking-tight small:text-3xl">
                {displayName}
              </h2>
              <p className="mt-2 text-sm leading-6 text-white/80">
                {t("profile.form.cardDescription")}
              </p>
            </div>
          </div>
          <div className="rounded-2xl bg-white/15 px-4 py-3 text-sm font-semibold text-white/90 ring-1 ring-white/20 backdrop-blur">
            {t("profile.form.phoneReadonlyBadge")}
          </div>
        </div>
      </div>

      <div className="space-y-6 p-5 small:p-8">
        <div className="grid gap-5 small:grid-cols-2">
          <div className="space-y-2">
            <label
              className="text-sm font-semibold text-slate-800"
              htmlFor="profile-first-name"
            >
              {t("profile.form.firstNameLabel")}
            </label>
            <Input
              id="profile-first-name"
              name="first_name"
              autoComplete="given-name"
              maxLength={PROFILE_NAME_MAX_LENGTH}
              value={values.first_name}
              onChange={(event) =>
                updateField("first_name", event.target.value)
              }
              className="h-12 rounded-2xl border-slate-200 bg-slate-50 text-base focus-visible:ring-emerald-500"
              placeholder={t("profile.form.firstNamePlaceholder")}
              aria-describedby="profile-name-help profile-form-message"
              data-testid="profile-first-name-input"
              required
            />
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-semibold text-slate-800"
              htmlFor="profile-last-name"
            >
              {t("profile.form.lastNameLabel")}
            </label>
            <Input
              id="profile-last-name"
              name="last_name"
              autoComplete="family-name"
              maxLength={PROFILE_NAME_MAX_LENGTH}
              value={values.last_name}
              onChange={(event) => updateField("last_name", event.target.value)}
              className="h-12 rounded-2xl border-slate-200 bg-slate-50 text-base focus-visible:ring-emerald-500"
              placeholder={t("profile.form.lastNamePlaceholder")}
              aria-describedby="profile-name-help profile-form-message"
              data-testid="profile-last-name-input"
              required
            />
          </div>
        </div>

        <p id="profile-name-help" className="text-xs leading-5 text-slate-500">
          {t("profile.form.nameHelp")}
        </p>

        <div className="h-px bg-slate-100" />

        <div className="space-y-2">
          <label
            className="text-sm font-semibold text-slate-800"
            htmlFor="profile-phone"
          >
            {t("profile.form.phoneLabel")}
          </label>
          <Input
            id="profile-phone"
            name="phone"
            type="tel"
            value={customer.phone ?? ""}
            className="h-12 rounded-2xl border-slate-200 bg-slate-100 text-left text-base tracking-wider text-slate-500 focus-visible:ring-emerald-500"
            dir="ltr"
            aria-describedby="profile-phone-help"
            data-testid="profile-phone-input"
            readOnly
          />
          <p
            id="profile-phone-help"
            className="text-xs leading-5 text-slate-500"
          >
            {t("profile.form.phoneHelp")}
          </p>
        </div>

        {formError ? (
          <p
            id="profile-form-message"
            className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600"
            role="alert"
            data-testid="profile-form-error"
          >
            {formError}
          </p>
        ) : null}

        {showSuccess ? (
          <p
            id="profile-form-message"
            className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700"
            role="status"
            data-testid="profile-form-success"
          >
            {t("profile.form.success")}
          </p>
        ) : null}

        <div className="flex flex-col gap-3 small:flex-row small:items-center small:justify-between">
          <p className="text-xs leading-5 text-slate-500">
            {t("profile.form.submitHelp")}
          </p>
          <Button
            type="submit"
            size="lg"
            className={cn("w-full small:w-auto", !isDirty && "opacity-80")}
            disabled={isPending || !isDirty}
            data-testid="profile-save-button"
          >
            {isPending ? t("profile.form.saving") : t("profile.form.save")}
          </Button>
        </div>
      </div>
    </form>
  )
}
