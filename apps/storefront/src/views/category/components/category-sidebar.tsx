"use client"

import "@lib/i18n/react"

import {
  BottomSheet,
  BottomSheetClose,
  BottomSheetContent,
  BottomSheetTitle,
  BottomSheetTrigger,
  Button,
  Input,
} from "@components/ui"
import { cn } from "@lib/utils"
import Fuse from "fuse.js"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { useSearchParams } from "next/navigation"
import {
  useDeferredValue,
  useMemo,
  useState,
  type MouseEventHandler,
} from "react"
import { useTranslation } from "react-i18next"

import type { CategoryNodeProps, CategorySidebarProps } from "../types"
import {
  flattenCategories,
  getCategoryHref,
  getCategoryTree,
} from "@lib/util/category-navigation"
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
  const isRoot = category.handle === rootHandle
  const hasActiveChild = hasSelectedDescendant(category, selectedCategoryHandle)
  const isActive = isRoot
    ? currentCategoryHandle === category.handle && !selectedCategoryHandle
    : selectedCategoryHandle === category.handle

  const href = getCategoryHref({
    rootHandle,
    categoryHandle: isRoot ? undefined : category.handle,
    searchParams,
  })

  return { href, isActive, hasActiveChild }
}

const CategoryNode = ({
  category,
  currentCategoryHandle,
  depth = 0,
  rootHandle,
  selectedCategoryHandle,
  onCategorySelect,
}: CategoryNodeProps & { onCategorySelect?: MouseEventHandler<HTMLAnchorElement> }) => {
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
    <li className="relative">
      <LocalizedClientLink
        href={href}
        onClick={onCategorySelect}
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
          childCount > 0 && "pl-11 small:pl-2.5",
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
              onCategorySelect={onCategorySelect}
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
  onCategorySelect,
}: CategorySidebarProps & {
  onCategorySelect?: MouseEventHandler<HTMLAnchorElement>
}) => {
  const { t } = useTranslation()
  const [searchQuery, setSearchQuery] = useState("")
  const deferredSearchQuery = useDeferredValue(searchQuery)
  const searchParams = useSearchParams()
  const allCategoriesParams = new URLSearchParams(searchParams.toString())
  allCategoriesParams.delete("category")
  allCategoriesParams.delete("page")

  const categoryTree = useMemo(() => getCategoryTree(categories), [categories])
  const categorySearch = useMemo(
    () =>
      new Fuse(flattenCategories(categoryTree), {
        keys: ["name"],
        threshold: 0.3,
      }),
    [categoryTree],
  )
  const visibleCategories = useMemo(() => {
    const query = deferredSearchQuery.trim()

    if (!query) {
      return categoryTree
    }

    return categorySearch.search(query).map(({ item }) => ({
      ...item,
      category_children: [],
    }))
  }, [categorySearch, categoryTree, deferredSearchQuery])
  const isSearching = Boolean(deferredSearchQuery.trim())

  const allCategoriesHref = `/categories${
    allCategoriesParams.toString() ? `?${allCategoriesParams.toString()}` : ""
  }`
  const isAllActive = !currentCategoryHandle && !selectedCategoryHandle

  return (
    <div className="space-y-4 text-right" dir="rtl">
      <nav aria-label={t("category.sidebar.ariaLabel")}>
        <Input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder={t("category.sidebar.searchPlaceholder")}
          aria-label={t("category.sidebar.searchLabel")}
          className="mb-3 border-slate-200 text-right placeholder:text-slate-400 focus:ring-emerald-500"
        />
        <ul className="space-y-1">
          <li>
            <LocalizedClientLink
              href={allCategoriesHref}
              onClick={onCategorySelect}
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
          {visibleCategories.map((category) => (
            <CategoryNode
              key={category.id}
              category={category}
              currentCategoryHandle={currentCategoryHandle}
              rootHandle={category.handle}
              selectedCategoryHandle={selectedCategoryHandle}
              onCategorySelect={onCategorySelect}
            />
          ))}
        </ul>
        {isSearching && visibleCategories.length === 0 ? (
          <p className="py-3 text-center text-sm text-slate-500" role="status">
            {t("category.sidebar.noSearchResults")}
          </p>
        ) : null}
      </nav>

      <div className="border-t border-slate-200 pt-4">
        <SidebarSortFilter sortBy={sortBy} data-testid="sort-by-container" />
      </div>
    </div>
  )
}

export default function CategorySidebar(props: CategorySidebarProps) {
  const { t } = useTranslation()
  const [isBottomSheetOpen, setIsBottomSheetOpen] = useState(false)

  return (
    <>
      <aside className="sticky top-24 hidden max-h-[calc(100vh-7rem)] self-start overflow-y-auto rounded-xl border border-slate-200 bg-white small:block small:w-56 small:shrink-0">
        <div className="p-3">
          <SidebarContent {...props} />
        </div>
      </aside>

      <div className="sticky top-20 z-40 small:hidden">
        <BottomSheet
          open={isBottomSheetOpen}
          onOpenChange={setIsBottomSheetOpen}
        >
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
            <SidebarContent
              {...props}
              onCategorySelect={(event) => {
                if (
                  event.button === 0 &&
                  !event.metaKey &&
                  !event.ctrlKey &&
                  !event.shiftKey &&
                  !event.altKey
                ) {
                  setIsBottomSheetOpen(false)
                }
              }}
            />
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
