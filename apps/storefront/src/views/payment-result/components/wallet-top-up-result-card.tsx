"use client"

import Link from "next/link"

import { Badge, Button } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { cn } from "@lib/utils"
import { convertToLocale } from "@lib/util/money"
import type { WalletTopUp, WalletTopUpStatus } from "@lib/api/services/wallet"

import { PaymentDetailRow } from "./payment-detail-row"

type WalletTopUpResultStatus = WalletTopUpStatus | "unknown"

type WalletTopUpResultCardProps = {
  status: WalletTopUpResultStatus
  topUp?: WalletTopUp | null
  isLoading?: boolean
  description?: string
  pollingExhausted?: boolean
  isRefreshing?: boolean
  onRefresh?: () => void
}

const statusStyles: Record<
  WalletTopUpResultStatus,
  {
    icon: string
    badge: "emerald" | "amber" | "rose" | "slate"
    panel: string
    iconClassName: string
  }
> = {
  succeeded: {
    icon: "✓",
    badge: "emerald",
    panel: "from-emerald-50 via-white to-white",
    iconClassName: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  },
  failed: {
    icon: "×",
    badge: "rose",
    panel: "from-rose-50 via-white to-white",
    iconClassName: "bg-rose-100 text-rose-700 ring-rose-200",
  },
  cancelled: {
    icon: "!",
    badge: "amber",
    panel: "from-amber-50 via-white to-white",
    iconClassName: "bg-amber-100 text-amber-700 ring-amber-200",
  },
  pending: {
    icon: "…",
    badge: "amber",
    panel: "from-sky-50 via-white to-white",
    iconClassName: "bg-sky-100 text-sky-700 ring-sky-200",
  },
  processing: {
    icon: "…",
    badge: "amber",
    panel: "from-sky-50 via-white to-white",
    iconClassName: "bg-sky-100 text-sky-700 ring-sky-200",
  },
  unknown: {
    icon: "؟",
    badge: "slate",
    panel: "from-slate-50 via-white to-white",
    iconClassName: "bg-slate-100 text-slate-700 ring-slate-200",
  },
}

const isValidAmount = (amount: unknown): amount is number =>
  typeof amount === "number" && Number.isFinite(amount) && amount > 0

const getReference = (topUp?: WalletTopUp | null) =>
  topUp?.payment_reference?.trim() ||
  topUp?.gateway_transaction_id?.trim() ||
  null

const getContentKey = (status: WalletTopUpResultStatus) => {
  if (status === "pending" || status === "processing") {
    return "checking"
  }

  return status
}

export function WalletTopUpResultCard({
  status,
  topUp,
  isLoading,
  description,
  pollingExhausted = false,
  isRefreshing = false,
  onRefresh,
}: WalletTopUpResultCardProps) {
  const { t } = useTranslate()

  if (isLoading) {
    return (
      <section className="overflow-hidden rounded-[2rem] bg-white p-8 text-center shadow-xl shadow-slate-200/70 ring-1 ring-slate-100">
        <div className="mx-auto mb-5 h-16 w-16 animate-pulse rounded-full bg-slate-100" />
        <div className="mx-auto h-5 w-48 animate-pulse rounded-full bg-slate-100" />
        <div className="mx-auto mt-4 h-4 w-72 max-w-full animate-pulse rounded-full bg-slate-100" />
      </section>
    )
  }

  const contentKey = getContentKey(status)
  const styles = statusStyles[status]
  const reference = getReference(topUp)
  const bankTrackingCode = topUp?.bank_tracking_code?.trim() || null
  const amount = isValidAmount(topUp?.amount)
    ? convertToLocale({
        amount: topUp.amount,
        currency_code: topUp.currency_code,
      })
    : null
  const rows = [
    amount ? { label: t("wallet.result.amount"), value: amount } : null,
    reference
      ? { label: t("wallet.result.reference"), value: reference }
      : null,
    bankTrackingCode
      ? { label: t("wallet.result.bankTrackingCode"), value: bankTrackingCode }
      : null,
    topUp?.id ? { label: t("wallet.result.topUpId"), value: topUp.id } : null,
  ].filter((row): row is { label: string; value: string } => Boolean(row))

  return (
    <section className="overflow-hidden rounded-[2rem] bg-white shadow-xl shadow-slate-200/70 ring-1 ring-slate-100">
      <div
        className={cn(
          "bg-gradient-to-l p-6 text-center small:p-8",
          styles.panel,
        )}
      >
        <div
          className={cn(
            "mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-full text-4xl font-black ring-8",
            styles.iconClassName,
          )}
          aria-hidden="true"
        >
          {styles.icon}
        </div>
        <Badge variant={styles.badge} className="mb-4">
          {t(`wallet.result.badge.${contentKey}`)}
        </Badge>
        <h1 className="text-2xl font-black tracking-tight text-slate-950 small:text-3xl">
          {t(`wallet.result.${contentKey}.title`)}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm font-medium leading-7 text-slate-600 small:text-base">
          {description ?? t(`wallet.result.${contentKey}.description`)}
        </p>
      </div>

      <div className="space-y-6 p-5 small:p-7">
        {pollingExhausted ? (
          <div className="rounded-2xl border border-amber-100 bg-amber-50 p-4 text-sm leading-7 text-amber-800">
            <p>{t("wallet.result.checking.pollingStopped")}</p>
            {onRefresh ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3 border-amber-200 bg-white text-amber-800"
                isLoading={isRefreshing}
                onClick={onRefresh}
              >
                {t("wallet.result.checking.refresh")}
              </Button>
            ) : null}
          </div>
        ) : null}

        {rows.length ? (
          <div className="rounded-3xl border border-slate-100 bg-slate-50/70 p-4">
            <h2 className="mb-2 text-base font-black text-slate-950">
              {t("wallet.result.detailsTitle")}
            </h2>
            <dl>
              {rows.map((row) => (
                <PaymentDetailRow key={row.label} {...row} />
              ))}
            </dl>
          </div>
        ) : null}

        <Button asChild className="w-full" size="lg">
          <Link href="/account/wallet">
            {t(`wallet.result.${contentKey}.action`)}
          </Link>
        </Button>
      </div>
    </section>
  )
}
