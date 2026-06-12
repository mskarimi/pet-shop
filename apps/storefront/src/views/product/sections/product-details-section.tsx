import { t } from "@lib/i18n"
import { HttpTypes } from "@medusajs/types"
import { ProductDetailItem } from "../types"

export function ProductDetailsSection({
  product,
  details,
}: {
  product: HttpTypes.StoreProduct
  details: ProductDetailItem[]
}) {
  const hasDescription = Boolean(product.description?.trim())
  const hasDetails = details.length > 0

  if (!hasDescription && !hasDetails) {
    return null
  }

  return (
    <section className="content-container mt-10 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
      {hasDescription && (
        <article className="rounded-[2rem] border border-slate-100 bg-white p-6 shadow-sm">
          <h2 className="text-xl-semi text-slate-950">
            {t("product.description")}
          </h2>
          <p className="mt-4 whitespace-pre-line text-base-regular leading-7 text-slate-600">
            {product.description}
          </p>
        </article>
      )}

      {hasDetails && (
        <article className="rounded-[2rem] border border-slate-100 bg-white p-6 shadow-sm">
          <h2 className="text-xl-semi text-slate-950">
            {t("product.details")}
          </h2>
          <dl className="mt-4 divide-y divide-slate-100">
            {details.map((item) => (
              <div
                key={item.label}
                className="grid grid-cols-2 gap-4 py-3 text-small-regular"
              >
                <dt className="font-semibold text-slate-500">{item.label}</dt>
                <dd className="text-slate-900">{item.value}</dd>
              </div>
            ))}
          </dl>
        </article>
      )}
    </section>
  )
}
