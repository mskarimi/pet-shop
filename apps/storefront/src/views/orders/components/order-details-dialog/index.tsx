"use client"

import { Button, Dialog, DialogClose, DialogContent } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { useOrderQuery } from "@queries/orders"

import { CancelOrderButton } from "../cancel-order-button"
import { OrderDetailsContent } from "./content"
import { OrderDetailsHeader } from "./header"
import { OrderDetailsError, OrderDetailsLoading } from "./status-content"
import type { OrderDetailsDialogProps } from "./types"

export function OrderDetailsDialog({
  order,
  open,
  onOpenChange,
}: OrderDetailsDialogProps) {
  const { t } = useTranslate("common")
  const orderQuery = useOrderQuery(open ? order?.id : null)

  if (!order) {
    return null
  }

  const detailOrder = orderQuery.data?.order
  const headerOrder = detailOrder ?? order

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-5rem)] max-w-3xl flex-col overflow-hidden rounded-3xl p-0 small:max-h-[90vh]">
        <OrderDetailsHeader order={headerOrder} />

        {orderQuery.isLoading ? (
          <OrderDetailsLoading />
        ) : orderQuery.isError ? (
          <OrderDetailsError onRetry={() => orderQuery.refetch()} />
        ) : (
          <OrderDetailsContent order={detailOrder ?? order} />
        )}

        <div className="flex flex-col gap-3 border-t border-slate-100 bg-white px-5 py-4 small:flex-row small:items-center small:justify-between small:px-6">
          <CancelOrderButton order={headerOrder} className="w-full small:w-auto" />
          <DialogClose asChild>
            <Button
              type="button"
              variant="outline"
              className="w-full small:w-auto"
            >
              {t("orders.details.close")}
            </Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
