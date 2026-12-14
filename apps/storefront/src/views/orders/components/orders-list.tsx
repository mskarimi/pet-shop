"use client"

import { useEffect, useState } from "react"
import { Button } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { useOrdersQuery } from "@queries/orders"

import { ORDERS_PAGE_SIZE } from "../constants"
import type { AccountOrder } from "../types"
import { OrderCard } from "./order-card"
import { OrderDetailsDialog } from "./order-details-dialog"
import { OrderPagination } from "./order-pagination"
import { OrdersEmptyState } from "./orders-empty-state"
import { OrdersSkeleton } from "./orders-skeleton"

const EMPTY_ORDERS: AccountOrder[] = []

export function OrdersList() {
  const { t } = useTranslate("common")
  const [page, setPage] = useState(1)
  const [selectedOrder, setSelectedOrder] = useState<AccountOrder | null>(null)
  const offset = (page - 1) * ORDERS_PAGE_SIZE
  const ordersQuery = useOrdersQuery({ limit: ORDERS_PAGE_SIZE, offset })
  const orders = ordersQuery.data?.orders ?? EMPTY_ORDERS
  const totalCount = ordersQuery.data?.count

  useEffect(() => {
    if (
      selectedOrder &&
      !orders.some((order) => order.id === selectedOrder.id)
    ) {
      setSelectedOrder(null)
    }
  }, [orders, selectedOrder])

  if (ordersQuery.isLoading) {
    return <OrdersSkeleton />
  }

  if (ordersQuery.isError) {
    return (
      <div className="rounded-[2rem] border border-rose-100 bg-rose-50 p-6 text-right">
        <h2 className="text-lg font-black text-rose-700">
          {t("orders.error.title")}
        </h2>
        <p className="mt-2 text-sm leading-7 text-rose-600">
          {t("orders.error.description")}
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-5 border-rose-200 text-rose-700 hover:bg-white hover:text-rose-800"
          onClick={() => ordersQuery.refetch()}
        >
          {t("orders.error.retry")}
        </Button>
      </div>
    )
  }

  if (!orders.length) {
    return <OrdersEmptyState />
  }

  return (
    <>
      <div className="space-y-4" data-testid="orders-list">
        {orders.map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            onViewDetails={setSelectedOrder}
          />
        ))}
      </div>
      <OrderPagination
        page={page}
        offset={offset}
        ordersLength={orders.length}
        totalCount={totalCount}
        isFetching={ordersQuery.isFetching}
        onPageChange={setPage}
      />
      <OrderDetailsDialog
        order={selectedOrder}
        open={Boolean(selectedOrder)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedOrder(null)
          }
        }}
      />
    </>
  )
}
