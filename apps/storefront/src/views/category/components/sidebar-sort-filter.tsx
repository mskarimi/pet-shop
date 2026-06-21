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
    <fieldset className="space-y-3" data-testid={dataTestId}>
      <legend className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-slate-400">
        {t("category.sidebar.sortLabel")}
      </legend>
      <div className="grid gap-2">
        {sortOptionValues.map((value) => {
          const isActive = value === sortBy

          return (
            <label
              key={value}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-3 rounded-2xl border px-3 py-2.5 text-sm transition-all focus-within:ring-2 focus-within:ring-emerald-500 focus-within:ring-offset-2",
                {
                  "border-emerald-500 bg-emerald-600 font-semibold text-white shadow-sm shadow-emerald-200":
                    isActive,
                  "border-transparent bg-white text-slate-700 hover:border-emerald-100 hover:bg-emerald-50 hover:text-emerald-800":
                    !isActive,
                },
              )}
            >
              <span>{t(`category.sortOptions.${value}`)}</span>
              <span
                className={cn(
                  "flex size-4 items-center justify-center rounded-full border",
                  {
                    "border-white": isActive,
                    "border-slate-300": !isActive,
                  },
                )}
                aria-hidden
              >
                {isActive ? (
                  <span className="size-2 rounded-full bg-white" />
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
