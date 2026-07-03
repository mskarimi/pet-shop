"use client"

import "@lib/i18n/react"

import {
  BottomSheet,
  BottomSheetClose,
  BottomSheetContent,
  BottomSheetTitle,
  BottomSheetTrigger,
  Button,
} from "@components/ui"
import { cn } from "@lib/utils"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { useSearchParams } from "next/navigation"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import type { CategoryNodeProps, CategorySidebarProps } from "../types"
import { getTopLevelCategories } from "../utils"
import SidebarSortFilter from "./sidebar-sort-filter"

type CategoryLinkState = {
  href: string
  isActive: boolean
  hasActiveChild: boolean
}

const hasSelectedDescendant = (
  category: CategoryNodeProps["category"],
  selectedCategoryHandle?: string,
): boolean => {
  if (!selectedCategoryHandle) {
    return false
  }

  return (
    category.category_children?.some(
      (child) =>
        child.handle === selectedCategoryHandle ||
        hasSelectedDescendant(child, selectedCategoryHandle),
    ) ?? false
  )
}

const getCategoryLinkState = ({
  category,
  currentCategoryHandle,
  rootHandle,
  searchParams,
  selectedCategoryHandle,
}: Omit<CategoryNodeProps, "depth"> & {
  searchParams: URLSearchParams
}): CategoryLinkState => {
  const params = new URLSearchParams(searchParams.toString())
  const isRoot = category.handle === rootHandle
  const hasActiveChild = hasSelectedDescendant(category, selectedCategoryHandle)
  const isActive = isRoot
    ? currentCategoryHandle === category.handle && !selectedCategoryHandle
    : selectedCategoryHandle === category.handle

  if (isRoot) {
    params.delete("category")
  } else if (category.handle) {
    params.set("category", category.handle)
  }

  params.delete("page")
  const href = `/categories/${rootHandle}${
    params.toString() ? `?${params.toString()}` : ""
  }`

  return { href, isActive, hasActiveChild }
}

const CategoryNode = ({
  category,
  currentCategoryHandle,
  depth = 0,
  rootHandle,
  selectedCategoryHandle,
}: CategoryNodeProps) => {
  const searchParams = useSearchParams()
  const { t } = useTranslation()
  const { href, isActive, hasActiveChild } = getCategoryLinkState({
    category,
    currentCategoryHandle,
    rootHandle,
    searchParams: new URLSearchParams(searchParams.toString()),
    selectedCategoryHandle,
  })
  const childCount = category.category_children?.length ?? 0

  return (
    <li className={cn(depth > 0 && "relative")}>
      <LocalizedClientLink
        href={href}
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "group flex min-h-9 items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2",
          {
            "border-slate-950 bg-slate-950 font-semibold text-white hover:bg-slate-900":
              isActive,
            "border-slate-200 bg-slate-50 font-medium text-slate-950 hover:border-slate-300":
              !isActive && hasActiveChild,
            "border-transparent bg-transparent text-slate-600 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-950":
              !isActive && !hasActiveChild,
          },
        )}
        style={{ paddingRight: `${0.625 + depth * 0.7}rem` }}
      >
        <span className="min-w-0 truncate">{category.name}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          {isActive ? (
            <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden />
          ) : null}
          {childCount > 0 ? (
            <span
              className={cn(
                "text-[11px] tabular-nums leading-none",
                isActive ? "text-white/75" : "text-slate-400",
              )}
              aria-label={t("category.sidebar.childCount", {
                count: childCount,
              })}
            >
              {childCount}
            </span>
          ) : null}
        </span>
      </LocalizedClientLink>

      {childCount > 0 ? (
        <ul className="mr-2 mt-1 space-y-1 border-r border-slate-100 pr-2">
          {category.category_children?.map((child) => (
            <CategoryNode
              key={child.id}
              category={child}
              currentCategoryHandle={currentCategoryHandle}
              depth={depth + 1}
              rootHandle={rootHandle}
              selectedCategoryHandle={selectedCategoryHandle}
            />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

const SidebarContent = ({
  categories,
  currentCategoryHandle,
  selectedCategoryHandle,
  sortBy,
}: CategorySidebarProps) => {
  const { t } = useTranslation()
  const searchParams = useSearchParams()
  const allCategoriesParams = new URLSearchParams(searchParams.toString())
  allCategoriesParams.delete("category")
  allCategoriesParams.delete("page")

  const topLevelCategories = useMemo(
    () => getTopLevelCategories(categories),
    [categories],
  )

  const allCategoriesHref = `/categories${
    allCategoriesParams.toString() ? `?${allCategoriesParams.toString()}` : ""
  }`
  const isAllActive = !currentCategoryHandle && !selectedCategoryHandle

  return (
    <div className="space-y-4 text-right" dir="rtl">
      <nav aria-label={t("category.sidebar.ariaLabel")}>
        <ul className="space-y-1">
          <li>
            <LocalizedClientLink
              href={allCategoriesHref}
              aria-current={isAllActive ? "page" : undefined}
              className={cn(
                "flex min-h-9 items-center justify-between rounded-lg border px-2.5 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2",
                {
                  "border-slate-950 bg-slate-950 font-semibold text-white":
                    isAllActive,
                  "border-transparent bg-transparent text-slate-600 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-950":
                    !isAllActive,
                },
              )}
            >
              <span>{t("common.allCategories")}</span>
              {isAllActive ? (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-white"
                  aria-hidden
                />
              ) : null}
            </LocalizedClientLink>
          </li>
          {topLevelCategories.map((category) => (
            <CategoryNode
              key={category.id}
              category={category}
              currentCategoryHandle={currentCategoryHandle}
              rootHandle={category.handle}
              selectedCategoryHandle={selectedCategoryHandle}
            />
          ))}
        </ul>
      </nav>

      <div className="border-t border-slate-200 pt-4">
        <SidebarSortFilter sortBy={sortBy} data-testid="sort-by-container" />
      </div>
    </div>
  )
}

export default function CategorySidebar(props: CategorySidebarProps) {
  const { t } = useTranslation()

  return (
    <>
      <aside className="sticky top-24 hidden max-h-[calc(100vh-7rem)] self-start overflow-y-auto rounded-xl border border-slate-200 bg-white small:block small:w-56 small:shrink-0">
        <div className="p-3">
          <SidebarContent {...props} />
        </div>
      </aside>

      <div className="sticky top-20 z-40 small:hidden">
        <BottomSheet>
          <BottomSheetTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-between rounded-xl border-slate-200 bg-white px-3 text-slate-800 shadow-sm"
            >
              <span>{t("category.sidebar.mobileTrigger")}</span>
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                aria-hidden
              />
            </Button>
          </BottomSheetTrigger>
          <BottomSheetContent
            className="px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-3 text-right"
            dir="rtl"
          >
            <BottomSheetTitle className="sr-only">
              {t("category.sidebar.mobileTrigger")}
            </BottomSheetTitle>
            <SidebarContent {...props} />
            <BottomSheetClose asChild>
              <button
                type="button"
                className="mt-4 block w-full rounded-xl border border-slate-200 px-4 py-2.5 text-center text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                {t("common.close")}
              </button>
            </BottomSheetClose>
          </BottomSheetContent>
        </BottomSheet>
      </div>
    </>
  )
}
