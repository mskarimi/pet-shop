"use client"

import "@lib/i18n/react"

import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Button, clx } from "@modules/common/components/ui"
import RefinementList from "@views/category/components/refinement-list"
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@components/ui/drawer"
import { useSearchParams } from "next/navigation"
import { useTranslation } from "react-i18next"
import { useMemo } from "react"
import type { CategoryNodeProps, CategorySidebarProps } from "../types"
import { getTopLevelCategories } from "../utils"

const CategoryNode = ({
  category,
  currentCategoryHandle,
  depth = 0,
  rootHandle,
  selectedCategoryHandle,
}: CategoryNodeProps) => {
  const searchParams = useSearchParams()
  const params = new URLSearchParams(searchParams.toString())
  const isRoot = depth === 0
  const isActive = isRoot
    ? currentCategoryHandle === category.handle && !selectedCategoryHandle
    : selectedCategoryHandle === category.handle

  if (isRoot) {
    params.delete("category")
  } else if (category.handle) {
    params.set("category", category.handle)
  }

  params.delete("page")
  const categoryPath = isRoot ? category.handle : rootHandle
  const href = `/categories/${categoryPath}${
    params.toString() ? `?${params.toString()}` : ""
  }`

  return (
    <li>
      <LocalizedClientLink
        href={href}
        className={clx(
          "flex items-center justify-between rounded-xl px-3 py-2 text-sm transition-colors hover:bg-emerald-50 hover:text-emerald-700",
          {
            "bg-emerald-600 font-semibold text-white hover:bg-emerald-600 hover:text-white":
              isActive,
            "text-ui-fg-base": !isActive,
          },
        )}
        style={{ paddingRight: `${0.75 + depth * 0.75}rem` }}
      >
        <span>{category.name}</span>
        {category.category_children?.length ? (
          <span className="text-xs opacity-70">
            {category.category_children.length}
          </span>
        ) : null}
      </LocalizedClientLink>

      {!!category.category_children?.length && (
        <ul className="mt-1 space-y-1 border-r border-ui-border-base pr-2">
          {category.category_children.map((child) => (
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
      )}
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

  return (
    <div className="space-y-4 text-right" dir="rtl">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ui-fg-muted">
          دسته‌بندی‌ها
        </p>
        <h2 className="mt-1 text-xl font-bold text-ui-fg-base">غذای حیوانات</h2>
      </div>
      <ul className="space-y-1">
        <li>
          <LocalizedClientLink
            href={allCategoriesHref}
            className={clx(
              "flex items-center justify-between rounded-xl px-3 py-2 text-sm transition-colors hover:bg-emerald-50 hover:text-emerald-700",
              {
                "bg-emerald-600 font-semibold text-white hover:bg-emerald-600 hover:text-white":
                  !currentCategoryHandle && !selectedCategoryHandle,
                "text-ui-fg-base":
                  currentCategoryHandle || selectedCategoryHandle,
              },
            )}
          >
            <span>{t("common.allCategories")}</span>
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
      <div className="border-t border-ui-border-base pt-4">
        <RefinementList sortBy={sortBy} data-testid="sort-by-container" />
      </div>
    </div>
  )
}

export default function CategorySidebar(props: CategorySidebarProps) {
  return (
    <>
      <aside className="hidden small:block small:w-[300px] small:shrink-0">
        <div className="sticky top-24 rounded-large border border-ui-border-base bg-white p-4 shadow-sm">
          <SidebarContent {...props} />
        </div>
      </aside>

      <div className="small:hidden">
        <Drawer>
          <DrawerTrigger asChild>
            <Button variant="secondary" className="w-full rounded-full">
              مشاهده دسته‌بندی‌ها
            </Button>
          </DrawerTrigger>
          <DrawerContent className="text-right" dir="rtl">
            <DrawerTitle className="sr-only">دسته‌بندی محصولات</DrawerTitle>
            <SidebarContent {...props} />
            <DrawerClose asChild>
              <button
                type="button"
                className="mt-6 block w-full rounded-full border border-ui-border-base px-4 py-2 text-center text-sm"
              >
                بستن
              </button>
            </DrawerClose>
          </DrawerContent>
        </Drawer>
      </div>
    </>
  )
}
