"use client"

import Link from "next/link"
import { Button } from "@components/ui/button"

import type { PaymentResultStatus } from "../types"

type PaymentResultActionsProps = {
  status: PaymentResultStatus
  orderId?: string | null
  onRetry?: () => void
  retryLabel: string
  viewOrderLabel: string
  backToCheckoutLabel: string
  viewCartLabel: string
  goHomeLabel: string
  showRecoveryActions?: boolean
}

const checkoutHref = "/account/checkout"

export function PaymentResultActions({
  status,
  orderId,
  onRetry,
  retryLabel,
  viewOrderLabel,
  backToCheckoutLabel,
  viewCartLabel,
  goHomeLabel,
  showRecoveryActions = false,
}: PaymentResultActionsProps) {
  if (showRecoveryActions) {
    return (
      <div className="grid gap-3 small:grid-cols-3">
        <Button asChild size="lg" className="w-full">
          <Link href={checkoutHref}>{backToCheckoutLabel}</Link>
        </Button>
        <Button asChild variant="outline" size="lg" className="w-full">
          <Link href="/cart">{viewCartLabel}</Link>
        </Button>
        <Button asChild variant="outline" size="lg" className="w-full">
          <Link href="/">{goHomeLabel}</Link>
        </Button>
      </div>
    )
  }
  if (status === "success") {
    return (
      <div className="grid gap-3 small:grid-cols-2">
        {orderId ? (
          <Button asChild size="lg" className="w-full">
            <Link href="/account/orders">{viewOrderLabel}</Link>
          </Button>
        ) : null}
        <Button
          asChild
          variant={orderId ? "outline" : "primary"}
          size="lg"
          className="w-full"
        >
          <Link href="/">{goHomeLabel}</Link>
        </Button>
      </div>
    )
  }

  if (["failed", "canceled", "expired", "unpaid"].includes(status)) {
    return (
      <div className="grid gap-3 small:grid-cols-2">
        <Button asChild size="lg" className="w-full">
          <Link href={checkoutHref}>{backToCheckoutLabel}</Link>
        </Button>
        <Button asChild variant="outline" size="lg" className="w-full">
          <Link href="/cart">{viewCartLabel}</Link>
        </Button>
      </div>
    )
  }

  if (status === "pending" && onRetry) {
    return (
      <div className="grid gap-3 small:grid-cols-2">
        <Button type="button" size="lg" className="w-full" onClick={onRetry}>
          {retryLabel}
        </Button>
        <Button asChild variant="outline" size="lg" className="w-full">
          <Link href="/">{goHomeLabel}</Link>
        </Button>
      </div>
    )
  }

  return (
    <div className="grid gap-3 small:grid-cols-2">
      {onRetry ? (
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full"
          onClick={onRetry}
        >
          {retryLabel}
        </Button>
      ) : null}
      <Button asChild size="lg" className="w-full">
        <Link href="/">{goHomeLabel}</Link>
      </Button>
    </div>
  )
}
