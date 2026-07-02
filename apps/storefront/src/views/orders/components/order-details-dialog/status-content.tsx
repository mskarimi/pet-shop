import { Button } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"

export function OrderDetailsLoading() {
  const { t } = useTranslate("common")

  return (
    <div className="overflow-y-auto px-5 py-5 pb-20 text-right small:px-6 small:pb-6">
      <div className="rounded-2xl border border-slate-100 bg-white p-5">
        <p className="text-sm font-bold text-slate-500">
          {t("common.loading")}
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="h-20 animate-pulse rounded-2xl bg-slate-100"
            />
          ))}
        </div>
      </div>
    </div>
  )
}

type OrderDetailsErrorProps = {
  onRetry: () => void
}

export function OrderDetailsError({ onRetry }: OrderDetailsErrorProps) {
  const { t } = useTranslate("common")

  return (
    <div className="overflow-y-auto px-5 py-5 pb-20 text-right small:px-6 small:pb-6">
      <div className="rounded-2xl border border-rose-100 bg-rose-50 p-5">
        <h3 className="text-base font-black text-rose-700">
          {t("orders.error.title")}
        </h3>
        <p className="mt-2 text-sm leading-7 text-rose-600">
          {t("orders.error.description")}
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-5 border-rose-200 text-rose-700 hover:bg-white hover:text-rose-800"
          onClick={onRetry}
        >
          {t("orders.error.retry")}
        </Button>
      </div>
    </div>
  )
}
