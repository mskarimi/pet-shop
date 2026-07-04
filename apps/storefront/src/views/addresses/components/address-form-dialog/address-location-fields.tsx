import { Button } from "@components/ui"
import type { UseQueryResult } from "@tanstack/react-query"
import type { Control } from "react-hook-form"
import type {
  LocationCitiesResponse,
  LocationCity,
  LocationProvince,
  LocationProvincesResponse,
} from "@lib/api/services/locations"

import type { AddressFormMode } from "../../types"
import { AddressSelectField } from "./address-select-field"
import type { AddressFormValues } from "./schema"

type AddressLocationFieldsProps = {
  control: Control<AddressFormValues>
  mode: AddressFormMode
  t: (key: string) => string
  provincesQuery: UseQueryResult<LocationProvincesResponse, Error>
  citiesQuery: UseQueryResult<LocationCitiesResponse, Error>
  provinces: LocationProvince[]
  cities: LocationCity[]
  selectedProvince?: LocationProvince
  selectedCity?: LocationCity
  selectedProvinceCode: string
  provinceHydrated: boolean
  cityHydrated: boolean
  onProvinceChange: (province?: LocationProvince) => void
  onCityChange: (city?: LocationCity) => void
}

export function AddressLocationFields({
  control,
  mode,
  t,
  provincesQuery,
  citiesQuery,
  provinces,
  cities,
  selectedProvince,
  selectedCity,
  selectedProvinceCode,
  provinceHydrated,
  cityHydrated,
  onProvinceChange,
  onCityChange,
}: AddressLocationFieldsProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-4 small:flex-row">
        <AddressSelectField
          control={control}
          className="w-full small:flex-1"
          label={t("addresses.form.provinceLabel")}
          name="province"
          options={provinces}
          value={selectedProvince}
          onValueChange={onProvinceChange}
          placeholder={t("addresses.form.provincePlaceholder")}
          searchPlaceholder={t("addresses.form.searchProvince")}
          emptyText={t("addresses.form.emptyProvinces")}
          disabled={provincesQuery.isLoading || provincesQuery.isError}
          required
        />
        <AddressSelectField
          control={control}
          className="w-full small:flex-1"
          label={t("addresses.form.cityLabel")}
          name="city"
          options={cities}
          value={selectedCity}
          onValueChange={onCityChange}
          placeholder={
            selectedProvinceCode
              ? t("addresses.form.cityPlaceholder")
              : t("addresses.form.selectProvinceFirst")
          }
          searchPlaceholder={t("addresses.form.searchCity")}
          emptyText={t("addresses.form.emptyCities")}
          disabled={
            !selectedProvinceCode ||
            citiesQuery.isLoading ||
            citiesQuery.isError
          }
          required
        />
      </div>

      {provincesQuery.isError ? (
        <div
          className="flex flex-col gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-600 small:flex-row small:items-center small:justify-between"
          role="alert"
        >
          <span>{t("addresses.form.locationLoadError")}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => provincesQuery.refetch()}
          >
            {t("addresses.form.retry")}
          </Button>
        </div>
      ) : null}

      {selectedProvinceCode && citiesQuery.isLoading ? (
        <p className="rounded-2xl bg-slate-50 px-4 py-3 text-sm font-medium text-slate-600">
          {t("addresses.form.loadingCities")}
        </p>
      ) : null}

      {selectedProvinceCode && citiesQuery.isError ? (
        <div
          className="flex flex-col gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-600 small:flex-row small:items-center small:justify-between"
          role="alert"
        >
          <span>{t("addresses.form.cityLoadError")}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => citiesQuery.refetch()}
          >
            {t("addresses.form.retry")}
          </Button>
        </div>
      ) : null}

      {mode === "edit" &&
      provinceHydrated &&
      cityHydrated &&
      (!selectedProvince || !selectedCity) ? (
        <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-700">
          {t("addresses.form.locationReselectRequired")}
        </p>
      ) : null}
    </div>
  )
}
