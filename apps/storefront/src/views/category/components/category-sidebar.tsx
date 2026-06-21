"use client"

import "@lib/i18n/react"

import {
  Badge,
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
          "group flex items-center justify-between gap-3 rounded-2xl border px-3 py-2.5 text-sm transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2",
          {
            "border-emerald-500 bg-emerald-600 font-semibold text-white shadow-sm shadow-emerald-200 hover:bg-emerald-600":
              isActive,
            "border-emerald-100 bg-emerald-50 text-emerald-800 hover:border-emerald-200 hover:bg-emerald-100":
              !isActive && hasActiveChild,
            "border-transparent bg-white text-slate-700 hover:border-emerald-100 hover:bg-emerald-50 hover:text-emerald-800":
              !isActive && !hasActiveChild,
          },
        )}
        style={{ paddingRight: `${0.75 + depth * 0.85}rem` }}
      >
        <span className="min-w-0 truncate">{category.name}</span>
        <span className="flex shrink-0 items-center gap-2">
          {isActive ? (
            <span className="h-2 w-2 rounded-full bg-white" aria-hidden />
          ) : null}
          {childCount > 0 ? (
            <Badge
              variant={
                isActive ? "white" : hasActiveChild ? "emerald" : "slate"
              }
              className="px-2 py-0.5 text-[11px]"
              aria-label={t("category.sidebar.childCount", {
                count: childCount,
              })}
            >
              {childCount}
            </Badge>
          ) : null}
        </span>
      </LocalizedClientLink>

      {childCount > 0 ? (
        <ul className="mt-1.5 space-y-1 border-r border-dashed border-emerald-100 pr-2">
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
    <div className="space-y-5 text-right" dir="rtl">
      <nav aria-label={t("category.sidebar.ariaLabel")}>
        <ul className="space-y-1.5">
          <li>
            <LocalizedClientLink
              href={allCategoriesHref}
              aria-current={isAllActive ? "page" : undefined}
              className={cn(
                "flex items-center justify-between rounded-2xl border px-3 py-2.5 text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2",
                {
                  "border-emerald-500 bg-emerald-600 font-semibold text-white shadow-sm shadow-emerald-200":
                    isAllActive,
                  "border-transparent bg-white text-slate-700 hover:border-emerald-100 hover:bg-emerald-50 hover:text-emerald-800":
                    !isAllActive,
                },
              )}
            >
              <span>{t("common.allCategories")}</span>
              {isAllActive ? (
                <span className="h-2 w-2 rounded-full bg-white" />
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

      <div className="border-t border-slate-100 pt-5">
        <SidebarSortFilter sortBy={sortBy} data-testid="sort-by-container" />
      </div>
    </div>
  )
}

export default function CategorySidebar(props: CategorySidebarProps) {
  const { t } = useTranslation()

  return (
    <>
      <aside className="border border-slate-200 rounded-[2rem] sticky top-24 hidden max-h-[calc(100vh-7rem)] self-start overflow-y-auto small:block small:w-[250px] small:shrink-0">
        <div className="bg-white/95 p-4 ring-1 ring-slate-950/5 backdrop-blur">
          <SidebarContent {...props} />
        </div>
      </aside>

      <div className="sticky top-20 z-40 small:hidden">
        <BottomSheet>
          <BottomSheetTrigger asChild>
            <Button
              variant="secondary"
              className="w-full rounded-2xl border-emerald-100 bg-emerald-50 text-emerald-800"
            >
              {t("category.sidebar.mobileTrigger")}
            </Button>
          </BottomSheetTrigger>
          <BottomSheetContent
            className="px-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-4 text-right"
            dir="rtl"
          >
            <BottomSheetTitle className="sr-only">
              {t("category.sidebar.mobileTrigger")}
            </BottomSheetTitle>
            <SidebarContent {...props} />
            <BottomSheetClose asChild>
              <button
                type="button"
                className="mt-6 block w-full rounded-2xl border border-slate-200 px-4 py-3 text-center text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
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
