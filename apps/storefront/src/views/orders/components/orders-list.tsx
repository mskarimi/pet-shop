"use client"

import { useState } from "react"
import { Button } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { useOrdersQuery } from "@queries/orders"

import { ORDERS_PAGE_SIZE } from "../constants"
import type { AccountOrder } from "../types"
import { OrderCard } from "./order-card"
import { OrderDetailsDialog } from "./order-details-dialog"
import { OrdersEmptyState } from "./orders-empty-state"
import { OrdersSkeleton } from "./orders-skeleton"

export function OrdersList() {
  const { t } = useTranslate("common")
  const [selectedOrder, setSelectedOrder] = useState<AccountOrder | null>(null)
  const ordersQuery = useOrdersQuery({ limit: ORDERS_PAGE_SIZE, offset: 0 })
  const orders = ordersQuery.data ?? []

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
