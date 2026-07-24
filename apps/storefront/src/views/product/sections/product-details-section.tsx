import { t } from "@lib/i18n"
import { HttpTypes } from "@medusajs/types"

export function ProductDetailsSection({
  product,
}: {
  product: HttpTypes.StoreProduct
}) {
  const hasDescription = Boolean(product.description?.trim())

  if (!hasDescription) {
    return null
  }

  return (
    <section className="content-container mt-10">
      <article className="rounded-[2rem] border border-slate-100 bg-white p-6 shadow-sm">
        <h2 className="text-xl-semi text-slate-950">
          {t("product.description")}
        </h2>
        <p className="mt-4 whitespace-pre-line text-base-regular leading-7 text-slate-600">
          {product.description}
        </p>
      </article>
    </section>
  )
}
