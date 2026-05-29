import { clx } from "@modules/common/components/ui"

import { getProductPrice } from "@lib/util/get-product-price"
import { t } from "@lib/i18n"
import { HttpTypes } from "@medusajs/types"

export default function ProductPrice({
  product,
  variant,
}: {
  product: HttpTypes.StoreProduct
  variant?: HttpTypes.StoreProductVariant
}) {
  const { cheapestPrice, variantPrice } = getProductPrice({
    product,
    variantId: variant?.id,
  })

  const selectedPrice = variant ? variantPrice : cheapestPrice

  if (!selectedPrice) {
    return (
      <div className="block h-9 w-32 animate-pulse rounded-lg bg-gray-100" />
    )
  }

  return (
    <div className="flex flex-col gap-1 text-ui-fg-base">
      <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
        <span
          className={clx("text-3xl-semi text-slate-950", {
            "text-emerald-700": selectedPrice.price_type === "sale",
          })}
        >
          {!variant && (
            <span className="text-base-semi text-slate-500">از </span>
          )}
          <span
            data-testid="product-price"
            data-value={selectedPrice.calculated_price_number}
          >
            {selectedPrice.calculated_price}
          </span>
        </span>
        {selectedPrice.price_type === "sale" && (
          <span
            className="rounded-full bg-rose-50 px-3 py-1 text-small-semi text-rose-600"
            data-testid="product-discount"
          >
            {selectedPrice.percentage_diff}%
          </span>
        )}
      </div>
      {selectedPrice.price_type === "sale" && (
        <p className="text-base-regular text-slate-500">
          <span>{t("product.originalPrice")}: </span>
          <span
            className="line-through"
            data-testid="original-product-price"
            data-value={selectedPrice.original_price_number}
          >
            {selectedPrice.original_price}
          </span>
        </p>
      )}
    </div>
  )
}
