"use client"

import { Button } from "@components/ui"
import type { WalletTransaction } from "@lib/api/services/wallet"
import { t } from "@lib/i18n"
import { useWalletTransactionsQuery } from "@queries/wallet"
import { useCallback, useState } from "react"

import { WalletTransactionList } from "./wallet-transaction-list"
import { WalletTransactionPagination } from "./wallet-transaction-pagination"

const EMPTY_TRANSACTIONS: WalletTransaction[] = []

export function WalletTopUpHistory() {
  const [offset, setOffset] = useState(0)
  const query = useWalletTransactionsQuery(offset)
  const transactions = query.data?.transactions ?? EMPTY_TRANSACTIONS
  const limit = query.data?.limit ?? 10
  const count = query.data?.count ?? 0
  const hasPreviousPage = offset > 0
  const hasNextPage = offset + transactions.length < count
  const handlePreviousPage = useCallback(() => {
    setOffset((currentOffset) => Math.max(0, currentOffset - limit))
  }, [limit])
  const handleNextPage = useCallback(() => {
    setOffset((currentOffset) => currentOffset + limit)
  }, [limit])

  return (
    <section
      className="rounded-3xl border border-slate-100 bg-white p-5 text-right shadow-[0_20px_70px_-42px_rgba(15,23,42,0.35)] small:p-7"
      data-testid="wallet-transactions-section"
    >
      <div className="mb-5">
        <h2 className="text-xl font-black text-slate-950">
          {t("wallet.transactionsTitle")}
        </h2>
        <p className="mt-2 text-sm leading-7 text-slate-500">
          {t("wallet.transactions.description")}
        </p>
      </div>

      {query.isLoading ? (
        <div className="space-y-3" aria-hidden="true">
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      ) : query.isError ? (
        <div
          data-testid="wallet-transactions-error"
          className="rounded-2xl border border-amber-100 bg-amber-50 p-4 text-sm leading-7 text-amber-700"
        >
          <p>{t("wallet.transactions.error")}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3 border-amber-200 bg-white text-amber-800"
            onClick={() => query.refetch()}
          >
            {t("wallet.retry")}
          </Button>
        </div>
      ) : !transactions.length ? (
        <p
          data-testid="wallet-transactions-empty"
          className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm leading-7 text-slate-500"
        >
          {t("wallet.transactions.empty")}
        </p>
      ) : (
        <div data-testid="wallet-transactions-list">
          <WalletTransactionList transactions={transactions} />
          <WalletTransactionPagination
            page={Math.floor(offset / limit) + 1}
            hasPreviousPage={hasPreviousPage}
            hasNextPage={hasNextPage}
            isFetching={query.isFetching}
            onPreviousPage={handlePreviousPage}
            onNextPage={handleNextPage}
          />
        </div>
      )}
    </section>
  )
}
