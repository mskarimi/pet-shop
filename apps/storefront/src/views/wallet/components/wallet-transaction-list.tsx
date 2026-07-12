import type { WalletTransaction } from "@lib/api/services/wallet"
import { memo } from "react"

import { WalletTransactionItem } from "./wallet-transaction-item"

type WalletTransactionListProps = {
  transactions: WalletTransaction[]
}

export const WalletTransactionList = memo(function WalletTransactionList({
  transactions,
}: WalletTransactionListProps) {
  return (
    <div className="space-y-3">
      {transactions.map((transaction) => (
        <WalletTransactionItem key={transaction.id} transaction={transaction} />
      ))}
    </div>
  )
})
