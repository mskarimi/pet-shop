"use client"

import "@lib/i18n/react"

import { cn } from "@lib/utils"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback } from "react"
import { useTranslation } from "react-i18next"

export type SortOptions = "price_asc" | "price_desc" | "created_at"

type SidebarSortFilterProps = {
  sortBy: SortOptions
  "data-testid"?: string
}

const sortOptionValues: SortOptions[] = [
  "created_at",
  "price_asc",
  "price_desc",
]

export default function SidebarSortFilter({
  "data-testid": dataTestId,
  sortBy,
}: SidebarSortFilterProps) {
  const pathname = usePathname()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { t } = useTranslation()

  const setSort = useCallback(
    (value: SortOptions) => {
      const params = new URLSearchParams(searchParams.toString())
      params.set("sortBy", value)
      params.delete("page")

      router.push(`${pathname}?${params.toString()}`)
    },
    [pathname, router, searchParams],
  )

  return (
    <fieldset className="space-y-2" data-testid={dataTestId}>
      <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
        {t("category.sidebar.sortLabel")}
      </legend>
      <div className="grid gap-1">
        {sortOptionValues.map((value) => {
          const isActive = value === sortBy

          return (
            <label
              key={value}
              className={cn(
                "flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-sm transition-colors",
                {
                  "border-slate-950 bg-slate-950 font-semibold text-white":
                    isActive,
                  "border-transparent bg-transparent text-slate-600 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-950":
                    !isActive,
                },
              )}
            >
              <span>{t(`category.sortOptions.${value}`)}</span>
              <span
                className={cn(
                  "flex size-3.5 items-center justify-center rounded-full border",
                  {
                    "border-white": isActive,
                    "border-slate-300": !isActive,
                  },
                )}
                aria-hidden
              >
                {isActive ? (
                  <span className="size-1.5 rounded-full bg-white" />
                ) : null}
              </span>
              <input
                type="radio"
                name="category-sort"
                value={value}
                checked={isActive}
                onChange={() => setSort(value)}
                className="sr-only"
              />
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
