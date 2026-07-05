"use client"

import { t } from "@lib/i18n"
import { useWalletTopUpsQuery } from "@queries/wallet"

import { formatWalletAmount, formatWalletDate } from "../utils"

const statusLabel = (status?: string) => {
  switch (status) {
    case "succeeded":
      return t("wallet.topUp.status.succeeded")
    case "failed":
      return t("wallet.topUp.status.failed")
    case "cancelled":
      return t("wallet.topUp.status.cancelled")
    case "processing":
      return t("wallet.topUp.status.processing")
    default:
      return t("wallet.topUp.status.pending")
  }
}

export function WalletTopUpHistory() {
  const query = useWalletTopUpsQuery()

  return (
    <section className="rounded-3xl border border-slate-100 bg-white p-5 text-right shadow-[0_20px_70px_-42px_rgba(15,23,42,0.35)] small:p-7">
      <div className="mb-5">
        <h2 className="text-xl font-black text-slate-950">
          {t("wallet.topUp.historyTitle")}
        </h2>
        <p className="mt-2 text-sm leading-7 text-slate-500">
          {t("wallet.topUp.historyDescription")}
        </p>
      </div>

      {query.isLoading ? (
        <div className="space-y-3" aria-hidden="true">
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      ) : query.isError ? (
        <p className="rounded-2xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm leading-7 text-amber-700">
          {t("wallet.topUp.historyError")}
        </p>
      ) : !query.data?.top_ups.length ? (
        <p className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm leading-7 text-slate-500">
          {t("wallet.topUp.historyEmpty")}
        </p>
      ) : (
        <div className="space-y-3">
          {query.data.top_ups.map((topUp) => (
            <article
              key={topUp.id}
              className="grid gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-4 small:grid-cols-[1fr_auto] small:items-center"
            >
              <div>
                <p className="text-base font-black text-slate-950">
                  {formatWalletAmount(topUp.amount, topUp.currency_code)}
                </p>
                <p className="mt-1 text-xs leading-6 text-slate-500">
                  {formatWalletDate(topUp.created_at ?? topUp.processed_at)}
                </p>
              </div>
              <span className="inline-flex w-fit rounded-full bg-white px-3 py-1 text-xs font-black text-slate-700 ring-1 ring-slate-100">
                {statusLabel(topUp.status)}
              </span>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
