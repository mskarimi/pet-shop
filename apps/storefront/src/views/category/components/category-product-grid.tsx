"use client"

import "@lib/i18n/react"

import { Button } from "@components/ui"
import { Skeleton } from "@components/ui/skeleton"
import ProductCard from "@modules/common/components/product-card"
import Spinner from "@modules/common/icons/spinner"
import { categoryProductsInfiniteQueryOptions } from "@queries/category-products"
import { useInfiniteQuery } from "@tanstack/react-query"
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { useTranslation } from "react-i18next"
import { List } from "react-window"
import { CATEGORY_GRID_GAP, DEFAULT_CATEGORY_EMPTY_MESSAGE } from "../constants"
import type { CategoryProductGridProps, ProductRowProps } from "../types"
import { getColumnCount, getRowHeightCount } from "../utils"

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect

const DEFAULT_COLUMN_COUNT = 4

const ProductGridSkeleton = ({ itemCount = 8 }: { itemCount?: number }) => (
  <div
    className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
    aria-hidden="true"
    data-testid="category-grid-skeleton"
  >
    {Array.from({ length: itemCount }).map((_, index) => (
      <div
        key={index}
        className="min-h-[330px] rounded-large border border-ui-border-base bg-white p-3 shadow-sm"
      >
        <Skeleton className="aspect-[3/2] rounded-large bg-ui-bg-subtle" />
        <div className="mt-4 space-y-3">
          <Skeleton className="h-4 rounded-full bg-ui-bg-subtle" />
          <Skeleton className="h-4 w-2/3 rounded-full bg-ui-bg-subtle" />
          <Skeleton className="mr-auto h-5 w-1/2 rounded-full bg-ui-bg-subtle" />
          <Skeleton className="h-9 rounded-full bg-ui-bg-subtle" />
        </div>
      </div>
    ))}
  </div>
)

const ProductRow = ({
  ariaAttributes,
  columns,
  index,
  products,
  style,
}: ProductRowProps & {
  ariaAttributes: {
    "aria-posinset": number
    "aria-setsize": number
    role: "listitem"
  }
  index: number
  style: CSSProperties
}) => {
  const start = index * columns
  const rowProducts = products.slice(start, start + columns)
  const cardWidth = `calc((100% - ${CATEGORY_GRID_GAP * (columns - 1)}px) / ${columns})`

  return (
    <div
      {...ariaAttributes}
      style={{ ...style, boxSizing: "border-box" }}
      className="px-1 pb-4"
    >
      <div className="flex h-full flex-row" style={{ gap: CATEGORY_GRID_GAP }}>
        {rowProducts.map((product) => (
          <div
            key={product.id}
            data-product-id={product.id}
            className="min-w-0"
            style={{ flex: `0 0 ${cardWidth}`, maxWidth: cardWidth }}
          >
            <ProductCard product={product} />
          </div>
        ))}
      </div>
    </div>
  )
}

export default function CategoryProductGrid({
  categoryId,
  regionId,
  sortBy,
  emptyMessage = DEFAULT_CATEGORY_EMPTY_MESSAGE,
  isCrawler,
}: CategoryProductGridProps) {
  const { t } = useTranslation()
  const gridRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState<number>()

  useIsomorphicLayoutEffect(() => {
    const element = gridRef.current

    if (!element) {
      return
    }

    const updateWidth = () => {
      setWidth(element.getBoundingClientRect().width)
    }

    updateWidth()

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateWidth)

      return () => window.removeEventListener("resize", updateWidth)
    }

    const resizeObserver = new ResizeObserver(updateWidth)
    resizeObserver.observe(element)

    return () => resizeObserver.disconnect()
  }, [])

  const columns = width ? getColumnCount(width) : DEFAULT_COLUMN_COUNT
  const isLayoutMeasured = isCrawler || width !== undefined
  const rowHeight = width === undefined ? 330 : getRowHeightCount(width)

  const query = useInfiniteQuery(
    categoryProductsInfiniteQueryOptions({ categoryId, regionId, sortBy }),
  )

  const products = useMemo(() => {
    const loadedProducts =
      query.data?.pages.flatMap((page) => page.products) ?? []
    const seenIds = new Set<string>()
    const dedupedProducts: typeof loadedProducts = []

    for (const product of loadedProducts) {
      if (!product?.id || seenIds.has(product.id)) {
        continue
      }

      seenIds.add(product.id)
      dedupedProducts.push(product)
    }

    return dedupedProducts
  }, [query.data?.pages])

  const rowCount = Math.ceil(products.length / columns)
  const hasProducts = products.length > 0
  const listHeight = Math.min(
    Math.max(rowHeight * Math.min(rowCount || 1, 2), rowHeight),
    920,
  )

  if (query.isError && !hasProducts) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-large border border-rose-200 bg-rose-50 p-6 text-right text-rose-700"
      >
        <span>{t("category.grid.loadError")}</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t("category.grid.retry")}
        </Button>
      </div>
    )
  }

  if (query.isPending) {
    return (
      <div ref={gridRef} className="relative space-y-4" aria-busy="true">
        <ProductGridSkeleton />
      </div>
    )
  }

  if (!hasProducts) {
    return (
      <div className="rounded-large border border-dashed border-ui-border-base bg-white p-10 text-center text-ui-fg-muted">
        {emptyMessage}
      </div>
    )
  }

  if (isCrawler) {
    return (
      <div className="space-y-4" role="list">
        {products.map((product) => (
          <div
            key={product.id}
            role="listitem"
            data-product-id={product.id}
            className="w-full"
          >
            <ProductCard product={product} />
          </div>
        ))}
      </div>
    )
  }

  if (!isLayoutMeasured) {
    return (
      <div ref={gridRef} className="relative space-y-4">
        <ProductGridSkeleton itemCount={columns} />
      </div>
    )
  }

  return (
    <div ref={gridRef} className="relative min-h-[70dvh] space-y-4">
      <List
        className="no-scrollbar"
        defaultHeight={listHeight}
        rowComponent={ProductRow}
        rowCount={rowCount}
        rowHeight={rowHeight}
        rowProps={{ columns, products }}
        overscanCount={2}
        style={{ height: listHeight, width: "100%" }}
        onRowsRendered={({ stopIndex }: { stopIndex: number }) => {
          if (
            stopIndex >= rowCount - 2 &&
            query.hasNextPage &&
            !query.isFetchingNextPage &&
            !query.isFetchNextPageError
          ) {
            void query.fetchNextPage()
          }
        }}
      />

      {query.isFetchingNextPage && (
        <div className="flex items-center justify-center gap-2 py-4 text-sm text-ui-fg-muted">
          <Spinner />
          {t("category.grid.loadingMore")}
        </div>
      )}

      {query.isFetchNextPageError && (
        <div
          role="alert"
          data-testid="category-next-page-error"
          className="flex flex-wrap items-center justify-between gap-3 rounded-large border border-rose-200 bg-rose-50 px-4 py-3 text-right text-sm text-rose-700"
        >
          <span>{t("category.grid.nextPageError")}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="category-next-page-retry"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t("category.grid.retry")}
          </Button>
        </div>
      )}
    </div>
  )
}
