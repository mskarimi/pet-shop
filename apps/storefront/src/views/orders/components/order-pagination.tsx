"use client"

import { Button } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"

import { ORDERS_PAGE_SIZE } from "../constants"

type OrderPaginationProps = {
  page: number
  offset: number
  ordersLength: number
  totalCount?: number
  isFetching: boolean
  onPageChange: (page: number) => void
}

export function OrderPagination({
  page,
  offset,
  ordersLength,
  totalCount,
  isFetching,
  onPageChange,
}: OrderPaginationProps) {
  const { t } = useTranslate("common")
  const hasPreviousPage = page > 1
  const hasNextPage =
    typeof totalCount === "number"
      ? offset + ordersLength < totalCount
      : ordersLength === ORDERS_PAGE_SIZE

  if (!ordersLength) {
    return (
      <div className="rounded-[2rem] border border-dashed border-slate-200 bg-white p-8 text-center shadow-sm">
        <p className="text-base font-bold text-slate-700">
          {t("orders.pagination.noOrders")}
        </p>
        <Button type="button" className="mt-5" onClick={() => onPageChange(1)}>
          {t("orders.pagination.firstPage")}
        </Button>
      </div>
    )
  }

  return (
    <div
      className="mt-6 flex flex-col gap-3 rounded-[1.5rem] border border-slate-100 bg-white/90 p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between"
      data-testid="orders-pagination"
    >
      <p className="text-center text-sm font-bold text-slate-600 sm:text-right">
        {t("orders.pagination.page", { page })}
      </p>
      <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center">
        <Button
          type="button"
          variant="outline"
          className="min-h-12 rounded-2xl"
          disabled={!hasPreviousPage || isFetching}
          onClick={() => onPageChange(Math.max(1, page - 1))}
        >
          {t("orders.pagination.previous")}
        </Button>
        <Button
          type="button"
          className="min-h-12 rounded-2xl"
          disabled={!hasNextPage || isFetching}
          onClick={() => onPageChange(page + 1)}
        >
          {t("orders.pagination.next")}
        </Button>
      </div>
    </div>
  )
}
