import type { WalletTransaction } from "@lib/api/services/wallet"
import { t } from "@lib/i18n"
import { memo } from "react"

import {
  formatWalletAmount,
  formatWalletDate,
  getWalletTransactionDescription,
} from "../utils"

type WalletTransactionItemProps = {
  transaction: WalletTransaction
}

const getTransactionTypeLabel = (type: WalletTransaction["type"]) => {
  switch (type) {
    case "wallet_top_up":
      return t("wallet.transactions.types.walletTopUp")
    case "wallet_payment":
      return t("wallet.transactions.types.walletPayment")
    case "order_cancellation_refund":
      return t("wallet.transactions.types.orderCancellationRefund")
    case "manual_debit":
      return t("wallet.transactions.types.manualDebit")
    default:
      return t("wallet.transactions.types.manualCredit")
  }
}

export const WalletTransactionItem = memo(function WalletTransactionItem({
  transaction,
}: WalletTransactionItemProps) {
  const isDebit = transaction.direction === "debit"

  return (
    <article
      data-testid="wallet-transaction-item"
      data-transaction-id={transaction.id}
      data-transaction-type={transaction.type}
      className="grid gap-2 rounded-2xl border border-slate-100 bg-slate-50 px-3 py-3 small:grid-cols-[minmax(0,1fr)_auto] small:items-center small:gap-4"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="text-sm font-black text-slate-950 small:text-base">
            {getTransactionTypeLabel(transaction.type)}
          </p>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
              isDebit
                ? "bg-rose-100 text-rose-700"
                : "bg-emerald-100 text-emerald-700"
            }`}
          >
            {isDebit
              ? t("wallet.transactions.debit")
              : t("wallet.transactions.credit")}
          </span>
        </div>
        <p className="mt-0.5 truncate text-xs leading-5 text-slate-500">
          {getWalletTransactionDescription(transaction.description, t)}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-5 text-slate-500">
          <span>{formatWalletDate(transaction.created_at)}</span>
          {transaction.order_display_id ? (
            <span className="font-bold">
              {t("wallet.transactions.order", {
                order: transaction.order_display_id,
              })}
            </span>
          ) : transaction.reference ? (
            <span className="max-w-full truncate" dir="ltr">
              {transaction.reference}
            </span>
          ) : null}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-2 small:flex-col small:items-end small:gap-1 small:border-0 small:pt-0">
        <p
          className={`text-sm font-black small:text-base ${
            isDebit ? "text-rose-700" : "text-emerald-700"
          }`}
        >
          {formatWalletAmount(transaction.amount, transaction.currency_code)}
        </p>
        {transaction.status ? (
          <span className="inline-flex w-fit rounded-full bg-white px-2 py-0.5 text-[11px] font-black text-slate-700 ring-1 ring-slate-100">
            {transaction.status}
          </span>
        ) : null}
      </div>
    </article>
  )
})
