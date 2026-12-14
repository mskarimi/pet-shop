"use client"

import { useEffect, useMemo, useState } from "react"

import type { HttpTypes } from "@medusajs/types"
import { useCitiesQuery, useProvincesQuery } from "@queries/locations"
import type { LocationCity, LocationProvince } from "@lib/api/services/locations"

import type { AddressFormMode } from "../../types"
import type { AddressWithLocationMetadata } from "./types"

const EMPTY_PROVINCES: LocationProvince[] = []
const EMPTY_CITIES: LocationCity[] = []

const normalizeLocationName = (value?: string | null) =>
  value?.replace(/\s+/g, " ").trim() ?? ""

const getAddressLocationMetadata = (
  address?: HttpTypes.StoreCustomerAddress,
) => {
  const metadata = (address as AddressWithLocationMetadata | undefined)
    ?.metadata

  return {
    provinceCode:
      typeof metadata?.province_code === "string"
        ? metadata.province_code
        : undefined,
    cityCode:
      typeof metadata?.city_code === "string" ? metadata.city_code : undefined,
  }
}

const findLocationByCodeOrName = <
  TOption extends LocationProvince | LocationCity,
>(
  options: TOption[],
  code?: string,
  name?: string | null,
) => {
  if (code) {
    const optionByCode = options.find((option) => option.code === code)

    if (optionByCode) {
      return optionByCode
    }
  }

  const normalizedName = normalizeLocationName(name)

  if (!normalizedName) {
    return undefined
  }

  return options.find(
    (option) => normalizeLocationName(option.name) === normalizedName,
  )
}

type UseAddressLocationSelectionParams = {
  address?: HttpTypes.StoreCustomerAddress
  mode: AddressFormMode
  open: boolean
  onChange?: () => void
}

export function useAddressLocationSelection({
  address,
  mode,
  open,
  onChange,
}: UseAddressLocationSelectionParams) {
  const provincesQuery = useProvincesQuery(open)
  const [selectedProvinceCode, setSelectedProvinceCode] = useState("")
  const [selectedCityCode, setSelectedCityCode] = useState("")
  const [provinceHydrated, setProvinceHydrated] = useState(false)
  const [cityHydrated, setCityHydrated] = useState(false)
  const provinces = provincesQuery.data?.provinces ?? EMPTY_PROVINCES
  const selectedProvince = useMemo(
    () => provinces.find((province) => province.code === selectedProvinceCode),
    [provinces, selectedProvinceCode],
  )
  const citiesQuery = useCitiesQuery(selectedProvinceCode)
  const cities = citiesQuery.data?.cities ?? EMPTY_CITIES
  const selectedCity = useMemo(
    () => cities.find((city) => city.code === selectedCityCode),
    [cities, selectedCityCode],
  )

  const reset = () => {
    setSelectedProvinceCode("")
    setSelectedCityCode("")
    setProvinceHydrated(mode === "add")
    setCityHydrated(mode === "add")
  }

  useEffect(() => {
    if (
      !open ||
      mode !== "edit" ||
      provinceHydrated ||
      !provincesQuery.isSuccess
    ) {
      return
    }

    const { provinceCode } = getAddressLocationMetadata(address)
    const province = findLocationByCodeOrName(
      provinces,
      provinceCode,
      address?.province,
    )

    if (province) {
      setSelectedProvinceCode(province.code)
    } else {
      setCityHydrated(true)
    }

    setProvinceHydrated(true)
  }, [
    address,
    mode,
    open,
    provinceHydrated,
    provinces,
    provincesQuery.isSuccess,
  ])

  useEffect(() => {
    if (
      !open ||
      mode !== "edit" ||
      cityHydrated ||
      !selectedProvinceCode ||
      !citiesQuery.isSuccess
    ) {
      return
    }

    const { cityCode } = getAddressLocationMetadata(address)
    const city = findLocationByCodeOrName(cities, cityCode, address?.city)

    if (city) {
      setSelectedCityCode(city.code)
    }

    setCityHydrated(true)
  }, [
    address,
    cities,
    citiesQuery.isSuccess,
    cityHydrated,
    mode,
    open,
    selectedProvinceCode,
  ])

  const handleProvinceChange = (province?: LocationProvince) => {
    setSelectedProvinceCode(province?.code ?? "")
    setSelectedCityCode("")
    setCityHydrated(true)
    onChange?.()
  }

  const handleCityChange = (city?: LocationCity) => {
    setSelectedCityCode(city?.code ?? "")
    onChange?.()
  }

  return {
    provincesQuery,
    citiesQuery,
    provinces,
    cities,
    selectedProvince,
    selectedCity,
    selectedProvinceCode,
    provinceHydrated,
    cityHydrated,
    reset,
    handleProvinceChange,
    handleCityChange,
  }
}
