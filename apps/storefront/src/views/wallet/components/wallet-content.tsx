"use client"

import { Button } from "@components/ui"
import { t } from "@lib/i18n"
import { useStoreCreditAccountsQuery } from "@queries/wallet"

import { formatWalletAmount, getWalletErrorMessage } from "../utils"
import { WalletSkeleton } from "./wallet-skeleton"

export function WalletContent() {
  const walletQuery = useStoreCreditAccountsQuery()

  if (walletQuery.isLoading) {
    return <WalletSkeleton />
  }

  if (walletQuery.isError) {
    return (
      <div className="rounded-3xl border border-red-100 bg-white p-5 text-right shadow-[0_20px_60px_-35px_rgba(15,23,42,0.35)] small:p-6">
        <div className="flex flex-col gap-4 small:flex-row small:items-center small:justify-between">
          <div>
            <p className="text-lg font-black text-slate-950">
              {t("wallet.errorTitle")}
            </p>
            <p className="mt-2 text-sm leading-7 text-slate-500">
              {getWalletErrorMessage(
                walletQuery.error,
                t("wallet.errorDescription"),
              )}
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="self-start rounded-2xl border-red-100 text-red-700 hover:bg-red-50 small:self-auto"
            onClick={() => walletQuery.refetch()}
          >
            {t("wallet.retry")}
          </Button>
        </div>
      </div>
    )
  }

  const wallet = walletQuery.data?.wallet
  const accounts = wallet?.accounts ?? []

  if (!accounts.length) {
    return (
      <div className="rounded-3xl border border-slate-100 bg-white p-6 text-center shadow-[0_20px_60px_-35px_rgba(15,23,42,0.35)]">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-slate-950 text-sm font-black text-white">
          کیف
        </div>
        <h2 className="mt-5 text-xl font-black text-slate-950">
          {t("wallet.emptyTitle")}
        </h2>
        <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-slate-500">
          {t("wallet.emptyDescription")}
        </p>
      </div>
    )
  }

  const primaryAccount = wallet?.account ?? accounts[0]

  return (
    <section
      className="relative overflow-hidden rounded-3xl border border-slate-100 bg-white p-5 text-right shadow-[0_20px_70px_-42px_rgba(15,23,42,0.45)] small:p-7"
      data-testid="wallet-content"
    >
      <div className="pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-l from-transparent via-emerald-400 to-transparent" />

      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-black uppercase tracking-[0.2em] text-emerald-600">
            {t("wallet.availableCredit")}
          </p>
          <div className="mt-4 text-4xl font-black tracking-tight text-slate-950 small:text-5xl">
            {formatWalletAmount(
              wallet?.balance ?? primaryAccount.balance,
              wallet?.currency_code ?? primaryAccount.currency_code,
            )}
          </div>
        </div>

        <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-slate-950 text-sm font-black text-white shadow-lg shadow-slate-950/10">
          کیف
        </div>
      </div>
    </section>
  )
}
