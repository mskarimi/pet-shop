"use client"

import { t } from "@lib/i18n"
import { HttpTypes } from "@medusajs/types"
import ErrorMessage from "@modules/common/components/error-message"
import DeleteButton from "@modules/common/components/delete-button"
import LineItemOptions from "@modules/common/components/line-item-options"
import LineItemPrice from "@modules/common/components/line-item-price"
import LineItemUnitPrice from "@modules/common/components/line-item-unit-price"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Table, Text, clx } from "@modules/common/components/ui"
import Spinner from "@modules/common/icons/spinner"
import Thumbnail from "@views/product/components/thumbnail"
import { useUpdateCartLineItemMutation } from "@queries/cart"
import { useState } from "react"
import { CART_MAX_QUANTITY_FALLBACK } from "../constants"
import { CartItemSelect } from "./cart-item-select"

type CartItemProps = {
  item: HttpTypes.StoreCartLineItem
  type?: "full" | "preview"
  currencyCode: string
  cartId?: string
}

export function CartItem({
  item,
  type = "full",
  currencyCode,
  cartId,
}: CartItemProps) {
  const updateLineItemMutation = useUpdateCartLineItemMutation()
  const [updating, setUpdating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const changeQuantity = async (quantity: number) => {
    setError(null)
    setUpdating(true)

    await updateLineItemMutation.mutateAsync({
      cartId,
      lineId: item.id,
      quantity,
    })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        setUpdating(false)
      })
  }

  // TODO: Update this to grab the actual max inventory when it is exposed by the cart service.
  const maxQuantity = item.variant?.manage_inventory
    ? CART_MAX_QUANTITY_FALLBACK
    : CART_MAX_QUANTITY_FALLBACK

  if (type === "preview") {
    return (
      <Table.Row className="w-full" data-testid="product-row">
        <Table.Cell className="!pl-0 p-4 w-24">
          <LocalizedClientLink
            href={`/products/${item.product_handle}`}
            className="flex w-16"
          >
            <Thumbnail
              thumbnail={item.thumbnail}
              images={item.variant?.product?.images}
              size="square"
            />
          </LocalizedClientLink>
        </Table.Cell>

        <Table.Cell className="text-left">
          <Text
            className="text-sm leading-medium font-medium text-ui-fg-base"
            data-testid="product-title"
          >
            {item.product_title}
          </Text>
          <LineItemOptions
            variant={item.variant}
            data-testid="product-variant"
          />
        </Table.Cell>

        <Table.Cell className="!pr-0">
          <span className="flex h-full flex-col items-end justify-center !pr-0">
            <span className="flex gap-x-1">
              <Text className="text-ui-fg-muted">{item.quantity}x </Text>
              <LineItemUnitPrice
                item={item}
                style="tight"
                currencyCode={currencyCode}
              />
            </span>
            <LineItemPrice
              item={item}
              style="tight"
              currencyCode={currencyCode}
            />
          </span>
        </Table.Cell>
      </Table.Row>
    )
  }

  return (
    <article
      className="grid gap-4 rounded-3xl border border-slate-100 bg-white p-3 shadow-sm md:grid-cols-[132px_minmax(0,1fr)] md:p-4"
      data-testid="product-row"
    >
      <LocalizedClientLink
        href={`/products/${item.product_handle}`}
        className="block overflow-hidden rounded-2xl bg-slate-50"
      >
        <Thumbnail
          thumbnail={item.thumbnail}
          images={item.variant?.product?.images}
          size="square"
          className="!w-full !rounded-2xl !bg-slate-50 !p-0 shadow-none"
          data-testid="product-thumbnail"
        />
      </LocalizedClientLink>

      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <LocalizedClientLink href={`/products/${item.product_handle}`}>
              <h2
                className="line-clamp-2 text-base font-black leading-7 text-slate-950 hover:text-emerald-700 md:text-lg"
                data-testid="product-title"
              >
                {item.product_title}
              </h2>
            </LocalizedClientLink>
            <LineItemOptions
              variant={item.variant}
              data-testid="product-variant"
            />
          </div>

          <div className="text-right md:min-w-32">
            <p className="mb-1 text-xs font-bold text-slate-400">
              {t("cart.lineTotal")}
            </p>
            <LineItemPrice
              item={item}
              style="tight"
              currencyCode={currencyCode}
            />
          </div>
        </div>

        <div className="grid gap-3 rounded-2xl bg-slate-50 p-3 md:grid-cols-[1fr_auto_auto] md:items-center">
          <div>
            <p className="text-xs font-bold text-slate-400">
              {t("cart.unitPrice")}
            </p>
            <LineItemUnitPrice
              item={item}
              style="tight"
              currencyCode={currencyCode}
            />
          </div>

          <div className="flex items-center gap-2 md:justify-center">
            <span className="text-xs font-bold text-slate-500">
              {t("cart.quantity")}
            </span>
            <CartItemSelect
              value={item.quantity}
              onChange={(value) => changeQuantity(parseInt(value.target.value))}
              disabled={updating}
              className="h-10 w-16 rounded-full border-slate-200 bg-white p-3 text-center font-bold"
              data-testid="product-select-button"
              aria-label={t("cart.quantity")}
            >
              {/* TODO: Update this with the v2 way of managing inventory */}
              {Array.from(
                {
                  length: Math.min(maxQuantity, 10),
                },
                (_, i) => (
                  <option value={i + 1} key={i}>
                    {i + 1}
                  </option>
                ),
              )}
            </CartItemSelect>
            {updating && <Spinner />}
          </div>

          <DeleteButton
            id={item.id}
            cartId={cartId}
            className={clx("justify-start md:justify-end")}
            data-testid="product-delete-button"
          >
            {t("cart.remove")}
          </DeleteButton>
        </div>

        <ErrorMessage error={error} data-testid="product-error-message" />
      </div>
    </article>
  )
}
