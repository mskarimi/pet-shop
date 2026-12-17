import { Button } from "@components/ui"
import { t } from "@lib/i18n"
import { memo } from "react"

type WalletTransactionPaginationProps = {
  page: number
  hasPreviousPage: boolean
  hasNextPage: boolean
  isFetching: boolean
  onPreviousPage: () => void
  onNextPage: () => void
  testId?: string
}

export const WalletTransactionPagination = memo(
  function WalletTransactionPagination({
    page,
    hasPreviousPage,
    hasNextPage,
    isFetching,
    onPreviousPage,
    onNextPage,
    testId = "wallet-transactions-pagination",
  }: WalletTransactionPaginationProps) {
    return (
      <div
        className="mt-5 flex items-center justify-between gap-3"
        data-testid={testId}
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!hasPreviousPage || isFetching}
          onClick={onPreviousPage}
        >
          {t("wallet.transactions.previous")}
        </Button>
        <span className="text-xs font-bold text-slate-500">
          {t("wallet.transactions.page", { page })}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!hasNextPage || isFetching}
          onClick={onNextPage}
        >
          {t("wallet.transactions.next")}
        </Button>
      </div>
    )
  },
)
