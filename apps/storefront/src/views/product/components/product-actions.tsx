"use client"

import { QuantitySelector } from "@components/ui/quantity-selector"
import { t } from "@lib/i18n"
import { HttpTypes } from "@medusajs/types"
import Divider from "@modules/common/components/divider"
import { Button } from "@modules/common/components/ui"
import { useProductActions } from "../hooks/use-product-actions"
import MobileActions from "./mobile-actions"
import OptionSelect from "./option-select"
import ProductPrice from "./product-price"

type ProductActionsProps = {
  product: HttpTypes.StoreProduct
  region: HttpTypes.StoreRegion
  disabled?: boolean
}

export default function ProductActions({
  product,
  disabled,
}: ProductActionsProps) {
  const {
    actionsRef,
    handleAddToCart,
    inStock,
    inView,
    isAdding,
    isValidVariant,
    maxQuantity,
    options,
    quantity,
    selectedVariant,
    setOptionValue,
    setQuantity,
    stockQuantity,
  } = useProductActions(product)

  return (
    <>
      <div className="flex flex-col gap-y-2" ref={actionsRef}>
        <div>
          {(product.variants?.length ?? 0) > 1 && (
            <div className="flex flex-col gap-y-4">
              {(product.options || []).map((option) => {
                return (
                  <div key={option.id}>
                    <OptionSelect
                      option={option}
                      current={options[option.id]}
                      updateOption={setOptionValue}
                      title={option.title ?? ""}
                      data-testid="product-options"
                      disabled={!!disabled || isAdding}
                    />
                  </div>
                )
              })}
              <Divider />
            </div>
          )}
        </div>

        <ProductPrice product={product} variant={selectedVariant} />

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-3">
          <div className="text-small-semi text-slate-700">
            {t("cart.quantity")}
          </div>
          <QuantitySelector
            value={quantity}
            min={1}
            max={maxQuantity}
            onChange={setQuantity}
            className="border-slate-200"
          />
        </div>

        {selectedVariant && (
          <div
            className="text-small-semi text-slate-600"
            data-testid="stock-status"
          >
            {inStock ? t("product.inStock") : t("product.outOfStock")}
            {inStock && stockQuantity !== null ? ` (${stockQuantity})` : ""}
          </div>
        )}

        <Button
          onClick={handleAddToCart}
          disabled={
            !inStock ||
            !selectedVariant ||
            !!disabled ||
            isAdding ||
            !isValidVariant
          }
          variant="primary"
          className="h-12 w-full rounded-full bg-emerald-600 text-base font-bold hover:bg-emerald-700"
          isLoading={isAdding}
          data-testid="add-product-button"
        >
          {!selectedVariant
            ? t("product.selectVariant")
            : !inStock || !isValidVariant
              ? t("product.outOfStock")
              : t("cart.addToCart")}
        </Button>
        <MobileActions
          product={product}
          variant={selectedVariant}
          options={options}
          updateOptions={setOptionValue}
          inStock={inStock}
          handleAddToCart={handleAddToCart}
          isAdding={isAdding}
          show={!inView}
          optionsDisabled={!!disabled || isAdding}
        />
      </div>
    </>
  )
}
