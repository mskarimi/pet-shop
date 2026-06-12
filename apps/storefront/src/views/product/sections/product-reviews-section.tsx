import { t } from "@lib/i18n"
import { ProductReview } from "../types"

export function ProductReviewsSection({
  reviews,
}: {
  reviews: ProductReview[]
}) {
  if (!reviews.length) {
    return null
  }

  return (
    <section className="content-container mt-10">
      <div className="rounded-[2rem] border border-slate-100 bg-white p-6 shadow-sm">
        <div className="mb-6 flex items-center justify-between gap-4">
          <h2 className="text-xl-semi text-slate-950">
            {t("product.comments")}
          </h2>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-small-semi text-slate-600">
            {reviews.length}
          </span>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {reviews.map((review) => (
            <article
              key={review.id}
              className="rounded-3xl border border-slate-100 bg-slate-50 p-5"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  {review.title && (
                    <h3 className="text-base-semi text-slate-900">
                      {review.title}
                    </h3>
                  )}
                  {review.author && (
                    <p className="text-small-regular text-slate-500">
                      {review.author}
                    </p>
                  )}
                </div>
                {review.rating !== undefined && (
                  <span className="text-small-semi text-amber-500">
                    ★ {review.rating.toFixed(1)}
                  </span>
                )}
              </div>
              <p className="text-base-regular leading-7 text-slate-600">
                {review.comment}
              </p>
              {review.createdAt && (
                <p className="mt-4 text-small-regular text-slate-400">
                  {review.createdAt}
                </p>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
