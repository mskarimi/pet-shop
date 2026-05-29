"use client"

import { productService } from "@services/products"
import { sortProducts } from "@lib/util/sort-products"
import { HttpTypes } from "@medusajs/types"
import Spinner from "@modules/common/icons/spinner"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import { useInfiniteQuery } from "@tanstack/react-query"
import { CSSProperties, useEffect, useMemo, useState } from "react"
import { List } from "react-window"
import CategoryProductCard from "../category-product-card"

const PRODUCT_LIMIT = 12
const GRID_GAP = 16

type ProductPage = {
  products: HttpTypes.StoreProduct[]
  count: number
  nextPage: number | null
}

type CategoryProductGridProps = {
  categoryId: string
  regionId: string
  sortBy: SortOptions
  initialProducts: HttpTypes.StoreProduct[]
  initialCount: number
}

type ProductRowProps = {
  columns: number
  products: HttpTypes.StoreProduct[]
}

const getColumnCount = (width: number) => {
  if (width >= 1180) {
    return 4
  }

  if (width >= 820) {
    return 3
  }

  if (width >= 520) {
    return 2
  }

  return 2
}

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

  return (
    <div {...ariaAttributes} style={style} className="px-1 pb-4">
      <div
        className="grid h-full"
        style={{
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gap: GRID_GAP,
        }}
      >
        {rowProducts.map((product) => (
          <CategoryProductCard key={product.id} product={product} />
        ))}
      </div>
    </div>
  )
}

export default function CategoryProductGrid({
  categoryId,
  regionId,
  sortBy,
  initialProducts,
  initialCount,
}: CategoryProductGridProps) {
  const [width, setWidth] = useState(1024)

  useEffect(() => {
    const updateWidth = () => setWidth(window.innerWidth)

    updateWidth()
    window.addEventListener("resize", updateWidth)

    return () => window.removeEventListener("resize", updateWidth)
  }, [])

  const columns = getColumnCount(width)
  const rowHeight = width >= 1024 ? 430 : width >= 520 ? 410 : 390

  const query = useInfiniteQuery({
    queryKey: ["category-products", categoryId, regionId, sortBy],
    initialPageParam: 1,
    initialData: {
      pageParams: [1],
      pages: [
        {
          products: initialProducts,
          count: initialCount,
          nextPage: initialCount > PRODUCT_LIMIT ? 2 : null,
        },
      ],
    },
    queryFn: async ({ pageParam }): Promise<ProductPage> => {
      const offset = (pageParam - 1) * PRODUCT_LIMIT
      const response = await productService.list({
        limit: PRODUCT_LIMIT,
        offset,
        region_id: regionId,
        category_id: [categoryId],
        order: sortBy === "created_at" ? "created_at" : undefined,
        fields:
          "*variants.calculated_price,+variants.inventory_quantity,*variants.images,+metadata,+tags,",
      })

      return {
        products: response.products,
        count: response.count,
        nextPage:
          response.count > offset + PRODUCT_LIMIT ? pageParam + 1 : null,
      }
    },
    getNextPageParam: (lastPage) => lastPage.nextPage,
    staleTime: 30_000,
  })

  const products = useMemo(() => {
    const loadedProducts =
      query.data?.pages.flatMap((page) => page.products) ?? []
    return sortProducts([...loadedProducts], sortBy)
  }, [query.data?.pages, sortBy])

  const totalCount = query.data?.pages[0]?.count ?? initialCount
  const rowCount = Math.ceil(products.length / columns)
  const hasProducts = products.length > 0
  const listHeight = Math.min(
    Math.max(rowHeight * Math.min(rowCount || 1, 2), rowHeight),
    920,
  )

  if (query.isError) {
    return (
      <div className="rounded-large border border-rose-200 bg-rose-50 p-6 text-right text-rose-700">
        دریافت محصولات با خطا مواجه شد. لطفاً دوباره تلاش کنید.
      </div>
    )
  }

  if (!hasProducts && query.isFetching) {
    return (
      <div className="flex min-h-[360px] items-center justify-center rounded-large border border-ui-border-base bg-white">
        <div className="flex items-center gap-2 text-ui-fg-muted">
          <Spinner />
          <span>در حال بارگذاری محصولات...</span>
        </div>
      </div>
    )
  }

  if (!hasProducts) {
    return (
      <div className="rounded-large border border-dashed border-ui-border-base bg-white p-10 text-center text-ui-fg-muted">
        محصولی برای این دسته‌بندی پیدا نشد.
      </div>
    )
  }

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex items-center justify-between gap-4 text-sm text-ui-fg-muted">
        <span>
          {products.length} از {totalCount} محصول
        </span>
        {query.isFetching && (
          <span className="inline-flex items-center gap-2">
            <Spinner />
            بروزرسانی...
          </span>
        )}
      </div>

      <List
        className="no-scrollbar"
        defaultHeight={listHeight}
        rowComponent={ProductRow}
        rowCount={rowCount}
        rowHeight={rowHeight}
        rowProps={{ columns, products }}
        overscanCount={2}
        style={{ height: listHeight, width: "100%" }}
        onRowsRendered={({ stopIndex }) => {
          if (
            stopIndex >= rowCount - 2 &&
            query.hasNextPage &&
            !query.isFetchingNextPage
          ) {
            void query.fetchNextPage()
          }
        }}
      />

      {query.isFetchingNextPage && (
        <div className="flex items-center justify-center gap-2 py-4 text-sm text-ui-fg-muted">
          <Spinner />
          محصولات بیشتر در حال بارگذاری است...
        </div>
      )}

      {!query.hasNextPage && hasProducts && (
        <p className="pb-4 text-center text-sm text-ui-fg-muted">
          همه محصولات این فیلتر نمایش داده شد.
        </p>
      )}
    </div>
  )
}
