import {
  BottomSheet,
  BottomSheetClose,
  BottomSheetContent,
  BottomSheetTitle,
  Button,
} from "@components/ui"
import { cn } from "@lib/utils"
import React, { useMemo } from "react"

import useToggleState from "@lib/hooks/use-toggle-state"
import ChevronDown from "@modules/common/icons/chevron-down"
import X from "@modules/common/icons/x"

import { getProductPrice } from "@lib/util/get-product-price"
import OptionSelect from "./option-select"
import { HttpTypes } from "@medusajs/types"
import { isSimpleProduct } from "@lib/util/product"
import { t } from "@lib/i18n"

type MobileActionsProps = {
  product: HttpTypes.StoreProduct
  variant?: HttpTypes.StoreProductVariant
  options: Record<string, string | undefined>
  updateOptions: (title: string, value: string) => void
  inStock?: boolean
  handleAddToCart: () => void
  isAdding?: boolean
  show: boolean
  optionsDisabled: boolean
  cartActionDisabled: boolean
}

const MobileActions: React.FC<MobileActionsProps> = ({
  product,
  variant,
  options,
  updateOptions,
  inStock,
  handleAddToCart,
  isAdding,
  show,
  optionsDisabled,
  cartActionDisabled,
}) => {
  const { state, open: openDrawer, close: closeDrawer } = useToggleState()

  const price = getProductPrice({
    product: product,
    variantId: variant?.id,
  })

  const selectedPrice = useMemo(() => {
    if (!price) {
      return null
    }
    const { variantPrice, cheapestPrice } = price

    return variantPrice || cheapestPrice || null
  }, [price])

  const isSimple = isSimpleProduct(product)
  const selectedOptionLabel = Object.values(options).filter(Boolean).join(" / ")
  const addToCartDisabled = cartActionDisabled || Boolean(isAdding)

  return (
    <>
      <div
        className={cn(
          "fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5.75rem)] z-40 md:hidden",
          !show && "pointer-events-none",
        )}
      >
        <div
          className={cn(
            "rounded-3xl border border-slate-200 bg-white/95 p-3 shadow-[0_18px_50px_rgba(15,23,42,0.18)] backdrop-blur transition-all duration-300",
            show ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0",
          )}
          data-testid="mobile-actions"
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span
                className="block truncate text-sm font-bold text-slate-900"
                data-testid="mobile-title"
              >
                {product.title}
              </span>
              {selectedPrice ? (
                <div className="mt-1 flex items-end gap-2 text-sm font-bold text-slate-900">
                  {selectedPrice.price_type === "sale" && (
                    <span className="text-xs font-semibold text-slate-400 line-through">
                      {selectedPrice.original_price}
                    </span>
                  )}
                  <span
                    className={cn(
                      selectedPrice.price_type === "sale" && "text-emerald-700",
                    )}
                  >
                    {selectedPrice.calculated_price}
                  </span>
                </div>
              ) : (
                <div className="mt-1 text-xs font-semibold text-slate-500">
                  {t("product.priceUnavailable")}
                </div>
              )}
            </div>
          </div>
          <div
            className={cn("grid w-full grid-cols-2 gap-2", {
              "grid-cols-1": isSimple,
            })}
          >
            {!isSimple && (
              <Button
                onClick={openDrawer}
                type="button"
                variant="outline"
                size="lg"
                className="min-w-0 px-4 text-sm"
                data-testid="mobile-actions-button"
              >
                <span className="flex min-w-0 items-center justify-between gap-2">
                  <span className="truncate">
                    {variant && selectedOptionLabel
                      ? selectedOptionLabel
                      : t("product.selectVariant")}
                  </span>
                  <ChevronDown />
                </span>
              </Button>
            )}
            <Button
              onClick={handleAddToCart}
              disabled={addToCartDisabled}
              type="button"
              size="lg"
              className="px-4 text-sm"
              isLoading={isAdding}
              data-testid="mobile-cart-button"
            >
              {!variant
                ? t("product.selectVariant")
                : !inStock
                  ? t("product.outOfStock")
                  : t("cart.addToCart")}
            </Button>
          </div>
        </div>
      </div>

      <BottomSheet
        open={state}
        onOpenChange={(isOpen) => {
          if (isOpen) {
            openDrawer()
            return
          }

          closeDrawer()
        }}
      >
        <BottomSheetContent
          className="z-[75] rounded-t-3xl px-5 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-4 md:hidden"
          data-testid="mobile-actions-modal"
        >
          <div className="mb-5 flex items-center justify-between gap-4">
            <BottomSheetTitle className="text-base font-bold text-slate-900">
              {t("product.purchaseOptions")}
            </BottomSheetTitle>
            <BottomSheetClose asChild>
              <button
                type="button"
                className="flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-700 transition hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                data-testid="close-modal-button"
              >
                <X />
              </button>
            </BottomSheetClose>
          </div>

          {(product.variants?.length ?? 0) > 1 && (
            <div className="flex flex-col gap-y-6">
              {(product.options || []).map((option) => {
                return (
                  <div key={option.id}>
                    <OptionSelect
                      option={option}
                      current={options[option.id]}
                      updateOption={updateOptions}
                      title={option.title ?? ""}
                      disabled={optionsDisabled}
                    />
                  </div>
                )
              })}
            </div>
          )}
        </BottomSheetContent>
      </BottomSheet>
    </>
  )
}

export default MobileActions
