import { t } from "@lib/i18n"
import { ProductReviewSummary } from "../types"

export function RatingSummary({
  summary,
}: {
  summary: ProductReviewSummary | null
}) {
  if (!summary) {
    return null
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-small-semi text-slate-600">
      {summary.rating !== undefined && (
        <span className="inline-flex items-center gap-1 text-amber-500">
          <span aria-hidden="true">★★★★★</span>
          <span className="text-slate-700">{summary.rating.toFixed(1)}</span>
        </span>
      )}
      {summary.count !== undefined && (
        <span>
          {summary.count} {t("product.reviews")}
        </span>
      )}
    </div>
  )
}
