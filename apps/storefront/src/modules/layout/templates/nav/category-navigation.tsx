"use client"

import "@lib/i18n/react"

import type {
  NavbarCategory,
  NavbarCategorySnapshot,
} from "@lib/data/navbar-category-snapshot"
import { cn } from "@lib/utils"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import {
  getCategoryHref,
  sortCategoryTree,
} from "@lib/util/category-navigation"
import { usePathname } from "next/navigation"
import {
  type FocusEvent,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"

import { useNavbarCategoryRefresh } from "./use-navbar-category-refresh"

const CLOSE_DELAY = 120

const getCategoryHandleFromPathname = (pathname: string) => {
  const segments = pathname.split("/").filter(Boolean)
  const categoriesIndex = segments.lastIndexOf("categories")

  return categoriesIndex >= 0 ? segments[categoriesIndex + 1] : undefined
}

const hasSelectedDescendant = (
  category: NavbarCategory,
  selectedCategoryHandle?: string,
): boolean =>
  Boolean(selectedCategoryHandle) &&
  (category.category_children?.some(
    (child) =>
      child.handle === selectedCategoryHandle ||
      hasSelectedDescendant(child, selectedCategoryHandle),
  ) ??
    false)

type CategoryBranchProps = {
  category: NavbarCategory
  depth: number
  rootHandle: string
  selectedCategoryHandle?: string
  onNavigate: (selectedCategoryHandle?: string) => void
}

const CategoryBranch = ({
  category,
  depth,
  rootHandle,
  selectedCategoryHandle,
  onNavigate,
}: CategoryBranchProps) => {
  const { t } = useTranslation()
  const children = category.category_children ?? []
  const href = getCategoryHref({
    rootHandle,
    categoryHandle: category.handle,
  })
  const rootGroupClass = depth === 1 ? "mb-5 break-inside-avoid" : undefined
  const isActive = selectedCategoryHandle === category.handle
  const hasActiveChild = hasSelectedDescendant(category, selectedCategoryHandle)
  const linkClassName = cn(
    "block truncate rounded-lg px-2 py-1.5 text-sm leading-6 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
    isActive
      ? "bg-primary font-semibold text-primary-foreground hover:bg-primary-hover"
      : hasActiveChild
        ? "bg-muted font-semibold text-primary hover:bg-accent"
        : "text-muted-foreground hover:bg-muted hover:text-primary",
  )

  if (!children.length) {
    return (
      <li className={rootGroupClass}>
        <LocalizedClientLink
          href={href}
          onClick={() => onNavigate(category.handle)}
          aria-current={isActive ? "page" : undefined}
          className={linkClassName}
        >
          {category.name}
        </LocalizedClientLink>
      </li>
    )
  }

  if (depth < 2) {
    return (
      <li className={rootGroupClass}>
        <LocalizedClientLink
          href={href}
          onClick={() => onNavigate(category.handle)}
          aria-current={isActive ? "page" : undefined}
          className={cn(
            linkClassName,
            !isActive && "font-semibold text-foreground",
          )}
        >
          {category.name}
        </LocalizedClientLink>
          <ul className="mr-2 border-r border-border pr-2">
          {children.map((child) => (
            <CategoryBranch
              key={child.id}
              category={child}
              depth={depth + 1}
              rootHandle={rootHandle}
              selectedCategoryHandle={selectedCategoryHandle}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      </li>
    )
  }

  return (
    <li className={cn("mt-1", rootGroupClass)}>
      <div className="flex min-w-0 items-center gap-1">
        <LocalizedClientLink
          href={href}
          onClick={() => onNavigate(category.handle)}
          aria-current={isActive ? "page" : undefined}
          className={cn("min-w-0 flex-1", linkClassName)}
        >
          {category.name}
        </LocalizedClientLink>
        <details className="group shrink-0">
          <summary
            className="flex size-8 cursor-pointer list-none items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"
            aria-label={t("navigation.categorySubcategories", {
              category: category.name,
            })}
          >
            <span
              className="transition-transform group-open:rotate-180"
              aria-hidden
            >
              ⌄
            </span>
          </summary>
          <ul className="mr-3 border-r border-border pr-2">
            {children.map((child) => (
              <CategoryBranch
                key={child.id}
                category={child}
                depth={depth + 1}
                rootHandle={rootHandle}
                selectedCategoryHandle={selectedCategoryHandle}
                onNavigate={onNavigate}
              />
            ))}
          </ul>
        </details>
      </div>
    </li>
  )
}

type MegaMenuPanelProps = {
  category: NavbarCategory
  currentCategoryHandle?: string
  isOpen: boolean
  onNavigate: (selectedCategoryHandle?: string) => void
  selectedCategoryHandle?: string
}

const MegaMenuPanel = ({
  category,
  currentCategoryHandle,
  isOpen,
  onNavigate,
  selectedCategoryHandle,
}: MegaMenuPanelProps) => {
  const { t } = useTranslation()
  const children = category.category_children ?? []
  const panelId = `category-mega-menu-${category.id}`
  const isRootActive =
    currentCategoryHandle === category.handle && !selectedCategoryHandle
  const hasActiveChild = hasSelectedDescendant(category, selectedCategoryHandle)

  return (
    <section
      id={panelId}
      aria-hidden={!isOpen}
      className={cn(
        "absolute inset-x-0 top-full z-[60] mt-3 max-h-[min(34rem,calc(100vh-6rem))] overflow-y-auto rounded-[1.5rem] border border-border bg-card p-5 text-right shadow-lg transition-[opacity,transform,visibility] duration-150",
        isOpen
          ? "visible translate-y-0 opacity-100"
          : "invisible pointer-events-none -translate-y-1 opacity-0",
      )}
    >
      <div className="mb-4 flex items-center justify-between gap-4 border-b border-border pb-4">
        <LocalizedClientLink
          href={getCategoryHref({ rootHandle: category.handle })}
          onClick={() => onNavigate()}
          aria-current={isRootActive ? "page" : undefined}
          className={cn(
            "min-w-0 truncate rounded-lg text-base font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            isRootActive
              ? "bg-primary px-2 py-1 text-primary-foreground hover:bg-primary-hover"
              : hasActiveChild
                ? "px-2 py-1 text-primary hover:bg-muted"
                : "text-foreground hover:text-primary",
          )}
        >
          {category.name}
        </LocalizedClientLink>
        <LocalizedClientLink
          href={getCategoryHref({ rootHandle: category.handle })}
          onClick={() => onNavigate()}
          className="shrink-0 rounded-lg px-2 py-1.5 text-xs font-bold text-primary transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {t("common.viewAll")}
        </LocalizedClientLink>
      </div>
      <ul className="columns-1 gap-x-6 sm:columns-2 lg:columns-3 xl:columns-4">
        {children.map((child) => (
          <CategoryBranch
            key={child.id}
            category={child}
            depth={1}
            rootHandle={category.handle}
            selectedCategoryHandle={selectedCategoryHandle}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
    </section>
  )
}

export default function CategoryNavigation({
  initialSnapshot,
}: {
  initialSnapshot: NavbarCategorySnapshot
}) {
  const { t } = useTranslation()
  const pathname = usePathname()
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const navigationRef = useRef<HTMLDivElement>(null)
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null)
  const [selectedCategoryHandle, setSelectedCategoryHandle] = useState<
    string | undefined
  >()
  const { snapshot, refreshOutcome, lastRefreshRequestId } =
    useNavbarCategoryRefresh(initialSnapshot)
  const categoryTree = useMemo(
    () => sortCategoryTree(snapshot.categories),
    [snapshot.categories],
  )
  const currentCategoryHandle = getCategoryHandleFromPathname(pathname || "")
  const diagnosticAttributes = {
    "data-navbar-cat-state": snapshot.state,
    "data-navbar-cat-render-mode": snapshot.renderMode,
    "data-navbar-cat-cache-state": snapshot.serverCacheState,
    "data-navbar-cat-validated-at":
      snapshot.validatedAtMs !== null ? String(snapshot.validatedAtMs) : "none",
    "data-navbar-cat-expires-at":
      snapshot.expiresAtMs !== null ? String(snapshot.expiresAtMs) : "none",
    "data-navbar-cat-refresh-outcome": refreshOutcome,
    "data-navbar-cat-request-id": snapshot.requestId ?? "none",
    "data-navbar-cat-refresh-request-id": lastRefreshRequestId ?? "none",
  }

  const clearCloseTimer = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  const closeMenu = () => {
    clearCloseTimer()
    setActiveCategoryId(null)
  }

  const scheduleClose = () => {
    clearCloseTimer()
    closeTimer.current = setTimeout(
      () => setActiveCategoryId(null),
      CLOSE_DELAY,
    )
  }

  useEffect(() => {
    closeMenu()
    // Close when Next.js completes a client-side navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  useEffect(() => {
    const updateSelectedCategory = () => {
      setSelectedCategoryHandle(
        new URLSearchParams(window.location.search).get("category") ||
          undefined,
      )
    }

    updateSelectedCategory()
    window.addEventListener("popstate", updateSelectedCategory)

    return () => window.removeEventListener("popstate", updateSelectedCategory)
  }, [pathname])

  useEffect(
    () => () => {
      clearCloseTimer()
    },
    [],
  )

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    const nextFocusTarget = event.relatedTarget

    if (
      nextFocusTarget instanceof Node &&
      navigationRef.current?.contains(nextFocusTarget)
    ) {
      return
    }

    scheduleClose()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault()
      closeMenu()
      return
    }

    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const triggers = Array.from(
        navigationRef.current?.querySelectorAll<HTMLAnchorElement>(
          "[data-category-trigger]",
        ) ?? [],
      )
      const currentIndex = triggers.indexOf(event.target as HTMLAnchorElement)

      if (currentIndex === -1) {
        return
      }

      event.preventDefault()
      const step = event.key === "ArrowLeft" ? 1 : -1
      triggers[
        (currentIndex + step + triggers.length) % triggers.length
      ]?.focus()
    }
  }

  const handleNavigate = (categoryHandle?: string) => {
    setSelectedCategoryHandle(categoryHandle)
    closeMenu()
  }

  if (!categoryTree.length) {
    return (
      <LocalizedClientLink
        href="/categories"
        className="inline-flex min-h-10 items-center rounded-2xl px-4 text-sm font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        data-testid="nav-categories-link"
        {...diagnosticAttributes}
      >
        {t("navigation.categories")}
      </LocalizedClientLink>
    )
  }

  return (
    <div
      ref={navigationRef}
      className="static flex h-full min-w-0 items-center"
      onPointerEnter={clearCloseTimer}
      onPointerLeave={scheduleClose}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      {...diagnosticAttributes}
    >
      <ul className="flex min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap no-scrollbar">
        {categoryTree.map((category) => {
          const hasChildren = (category.category_children?.length ?? 0) > 0
          const isOpen = activeCategoryId === category.id
          const isRootActive =
            currentCategoryHandle === category.handle && !selectedCategoryHandle
          const hasActiveChild = hasSelectedDescendant(
            category,
            selectedCategoryHandle,
          )
          const panelId = `category-mega-menu-${category.id}`

          return (
            <li key={category.id}>
              <LocalizedClientLink
                href={getCategoryHref({ rootHandle: category.handle })}
                data-category-trigger
                data-testid="nav-category-link"
                aria-controls={hasChildren ? panelId : undefined}
                aria-expanded={hasChildren ? isOpen : undefined}
                aria-haspopup={hasChildren ? "true" : undefined}
                onFocus={() => hasChildren && setActiveCategoryId(category.id)}
                onPointerEnter={() =>
                  hasChildren && setActiveCategoryId(category.id)
                }
                onClick={() => handleNavigate()}
                className={cn(
                  "inline-flex min-h-10 items-center gap-1 rounded-2xl px-3 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  isOpen || isRootActive
                    ? "bg-muted text-primary"
                    : hasActiveChild
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span className="max-w-36 truncate">{category.name}</span>
              </LocalizedClientLink>
              {hasChildren ? (
                <MegaMenuPanel
                  category={category}
                  currentCategoryHandle={currentCategoryHandle}
                  isOpen={isOpen}
                  onNavigate={handleNavigate}
                  selectedCategoryHandle={selectedCategoryHandle}
                />
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
