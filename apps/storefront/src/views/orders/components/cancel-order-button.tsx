"use client"

import { useState } from "react"
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { cn } from "@lib/utils"
import { useCancellationEligibility, useCancelOrderToWallet } from "@queries/orders"

import type { AccountOrder } from "../types"

type CancelOrderButtonProps = {
  order: AccountOrder
  className?: string
}

export function CancelOrderButton({
  order,
  className,
}: CancelOrderButtonProps) {
  const { t } = useTranslate("common")
  const [open, setOpen] = useState(false)
  const cancelOrderMutation = useCancelOrderToWallet()
  const isPending = cancelOrderMutation.isPending

  const eligibility = useCancellationEligibility(order.id)
  if (eligibility.data?.eligible !== true) {
    return null
  }

  const handleConfirm = () => {
    if (isPending) {
      return
    }

    cancelOrderMutation.mutate(order.id, {
      onSuccess: () => setOpen(false),
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => !isPending && setOpen(nextOpen)}
    >
      <Button
        type="button"
        variant="outline"
        className={cn(
          "border-rose-200 text-rose-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-800 focus-visible:ring-rose-500",
          className,
        )}
        onClick={() => setOpen(true)}
        disabled={isPending}
        isLoading={isPending}
        loadingContent={t("orders.cancel.loading")}
        data-testid="cancel-order-button"
      >
        {t("orders.cancel.button")}
      </Button>
      <DialogContent className="text-right" dir="rtl">
        <DialogTitle className="text-xl font-black text-slate-950">
          {t("orders.cancel.title")}
        </DialogTitle>
        <DialogDescription className="mt-3 text-sm leading-7 text-slate-600">
          {t("orders.cancel.description")}
        </DialogDescription>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <Button
            type="button"
            className="bg-rose-600 hover:bg-rose-700 focus-visible:ring-rose-600"
            onClick={handleConfirm}
            disabled={isPending}
            isLoading={isPending}
            loadingContent={t("orders.cancel.loading")}
          >
            {t("orders.cancel.confirm")}
          </Button>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={isPending}>
              {t("orders.cancel.dismiss")}
            </Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
