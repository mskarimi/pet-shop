"use client"

import "@lib/i18n/react"

import FilterRadioGroup from "@modules/common/components/filter-radio-group"
import { useTranslation } from "react-i18next"

export type SortOptions = "price_asc" | "price_desc" | "created_at"

type SortProductsProps = {
  sortBy: SortOptions
  setQueryParams: (name: string, value: SortOptions) => void
  "data-testid"?: string
}

const sortOptionValues: SortOptions[] = [
  "created_at",
  "price_asc",
  "price_desc",
]

const SortProducts = ({
  "data-testid": dataTestId,
  sortBy,
  setQueryParams,
}: SortProductsProps) => {
  const { t } = useTranslation()

  const handleChange = (value: string) => {
    setQueryParams("sortBy", value as SortOptions)
  }

  const sortOptions = sortOptionValues.map((value) => ({
    value,
    label: t(`category.sortOptions.${value}`),
  }))

  return (
    <FilterRadioGroup
      title={t("common.sortBy")}
      items={sortOptions}
      value={sortBy}
      handleChange={handleChange}
      data-testid={dataTestId}
    />
  )
}

export default SortProducts
