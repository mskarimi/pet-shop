"use client"

import { memo, useCallback, useState } from "react"

import { Button } from "@components/ui"
import type { WalletTopUp } from "@lib/api/services/wallet"
import { useTranslate } from "@lib/i18n/client"
import { cn } from "@lib/utils"
import { useWalletTopUpsQuery } from "@queries/wallet"

import {
  EMPTY_WALLET_VALUE,
  formatWalletAmount,
  formatWalletDate,
} from "../utils"
import { WalletTransactionPagination } from "./wallet-transaction-pagination"
import {
  getOptionalTrimmedText,
  getWalletTopUpGatewayKey,
  getWalletTopUpHistoryDateSource,
  normalizeWalletTopUpHistoryStatus,
  type WalletTopUpHistoryStatus,
} from "../utils/top-up-history"

const EMPTY_TOP_UPS: WalletTopUp[] = []

const statusBadgeStyles: Record<WalletTopUpHistoryStatus, string> = {
  succeeded: "bg-emerald-100 text-emerald-700",
  cancelled: "bg-amber-100 text-amber-800",
  failed: "bg-rose-100 text-rose-700",
  pending: "bg-sky-100 text-sky-800",
  processing: "bg-sky-100 text-sky-800",
  unknown: "bg-slate-200 text-slate-700",
}

const statusAmountStyles: Record<WalletTopUpHistoryStatus, string> = {
  succeeded: "text-emerald-700",
  cancelled: "text-slate-700",
  failed: "text-rose-700",
  pending: "text-slate-900",
  processing: "text-slate-900",
  unknown: "text-slate-700",
}

type WalletTopUpAttemptItemProps = {
  topUp: WalletTopUp
}

const WalletTopUpAttemptItem = memo(function WalletTopUpAttemptItem({
  topUp,
}: WalletTopUpAttemptItemProps) {
  const { t } = useTranslate()
  const status = normalizeWalletTopUpHistoryStatus(topUp.status)
  const gatewayKey = getWalletTopUpGatewayKey(topUp.gateway)
  const dateSource = getWalletTopUpHistoryDateSource(topUp)
  const formattedDate = dateSource ? formatWalletDate(dateSource) : null
  const displayDate =
    formattedDate && formattedDate !== EMPTY_WALLET_VALUE ? formattedDate : null
  const paymentReference = getOptionalTrimmedText(topUp.payment_reference)
  const bankTrackingCode = getOptionalTrimmedText(topUp.bank_tracking_code)
  const amount = formatWalletAmount(topUp.amount, topUp.currency_code || "irr")

  return (
    <li
      data-testid="wallet-top-up-history-item"
      data-top-up-id={topUp.id}
      data-top-up-status={status}
    >
      <article className="grid gap-2 rounded-2xl border border-slate-100 bg-slate-50 px-3 py-3 text-start small:grid-cols-[minmax(0,1fr)_auto] small:items-center small:gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-sm font-black text-slate-950 small:text-base">
              {t("wallet.topUp.historyAttemptTitle")}
            </p>
            <span
              data-testid="wallet-top-up-status"
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[11px] font-black",
                statusBadgeStyles[status],
              )}
            >
              {t(`wallet.topUp.status.${status}`)}
            </span>
          </div>

          {gatewayKey ? (
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              {t(`wallet.topUp.historyGateway.${gatewayKey}`)}
            </p>
          ) : null}

          {displayDate || paymentReference || bankTrackingCode ? (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] leading-5 text-slate-500">
              {displayDate ? (
                <time dateTime={dateSource ?? undefined}>{displayDate}</time>
              ) : null}
              {paymentReference ? (
                <span className="max-w-full truncate">
                  <span>{t("wallet.result.reference")}: </span>
                  <span dir="ltr" className="inline-block font-mono">
                    {paymentReference}
                  </span>
                </span>
              ) : null}
              {bankTrackingCode ? (
                <span className="max-w-full truncate">
                  <span>{t("wallet.result.bankTrackingCode")}: </span>
                  <span dir="ltr" className="inline-block font-mono">
                    {bankTrackingCode}
                  </span>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-2 small:flex-col small:items-end small:gap-1 small:border-0 small:pt-0">
          <p
            data-testid="wallet-top-up-amount"
            className={cn(
              "text-sm font-black small:text-base",
              statusAmountStyles[status],
            )}
          >
            {amount}
          </p>
        </div>
      </article>
    </li>
  )
})

export function WalletTopUpAttemptsSection() {
  const { t } = useTranslate()
  const [offset, setOffset] = useState(0)
  const query = useWalletTopUpsQuery(offset)
  const topUps = query.data?.top_ups ?? EMPTY_TOP_UPS
  const limit = query.data?.limit ?? 10
  const count = query.data?.count ?? 0
  const hasPreviousPage = offset > 0
  const hasNextPage = offset + topUps.length < count
  const handlePreviousPage = useCallback(() => {
    setOffset((currentOffset) => Math.max(0, currentOffset - limit))
  }, [limit])
  const handleNextPage = useCallback(() => {
    setOffset((currentOffset) => currentOffset + limit)
  }, [limit])

  return (
    <section
      className="rounded-3xl border border-slate-100 bg-white p-5 text-start shadow-[0_20px_70px_-42px_rgba(15,23,42,0.35)] small:p-7"
      data-testid="wallet-top-up-history-section"
      aria-labelledby="wallet-top-up-history-heading"
    >
      <div className="mb-5">
        <h2
          id="wallet-top-up-history-heading"
          className="text-xl font-black text-slate-950"
        >
          {t("wallet.topUp.historyTitle")}
        </h2>
      </div>

      {query.isLoading ? (
        <div
          className="space-y-3"
          data-testid="wallet-top-up-history-loading"
          aria-busy="true"
          aria-hidden="true"
        >
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      ) : query.isError ? (
        <div
          role="alert"
          data-testid="wallet-top-up-history-error"
          className="rounded-2xl border border-amber-100 bg-amber-50 p-4 text-sm leading-7 text-amber-800"
        >
          <p>{t("wallet.topUp.historyError")}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3 border-amber-200 bg-white text-amber-800"
            onClick={() => {
              void query.refetch()
            }}
          >
            {t("wallet.retry")}
          </Button>
        </div>
      ) : !topUps.length ? (
        <p
          data-testid="wallet-top-up-history-empty"
          className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm leading-7 text-slate-500"
        >
          {t("wallet.topUp.historyEmpty")}
        </p>
      ) : (
        <div>
          <ul
            className="space-y-3"
            data-testid="wallet-top-up-history-list"
          >
            {topUps.map((topUp) => (
              <WalletTopUpAttemptItem key={topUp.id} topUp={topUp} />
            ))}
          </ul>
          <WalletTransactionPagination
            page={Math.floor(offset / limit) + 1}
            hasPreviousPage={hasPreviousPage}
            hasNextPage={hasNextPage}
            isFetching={query.isFetching}
            onPreviousPage={handlePreviousPage}
            onNextPage={handleNextPage}
            testId="wallet-top-up-history-pagination"
          />
        </div>
      )}
    </section>
  )
}
