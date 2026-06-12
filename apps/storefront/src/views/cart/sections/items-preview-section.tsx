"use client"

import repeat from "@lib/util/repeat"
import { HttpTypes } from "@medusajs/types"
import { Table, clx } from "@modules/common/components/ui"
import SkeletonLineItem from "@modules/skeletons/components/skeleton-line-item"
import { CartItem } from "../components/cart-item"

type ItemsPreviewSectionProps = {
  cart: HttpTypes.StoreCart
}

export function ItemsPreviewSection({ cart }: ItemsPreviewSectionProps) {
  const items = cart.items
  const hasOverflow = items && items.length > 4
  const sortedItems = items
    ? [...items].sort((a, b) => {
        return (a.created_at ?? "") > (b.created_at ?? "") ? -1 : 1
      })
    : undefined

  return (
    <div
      className={clx({
        "pl-[1px] overflow-y-scroll overflow-x-hidden no-scrollbar max-h-[420px]":
          hasOverflow,
      })}
    >
      <Table>
        <Table.Body data-testid="items-table">
          {sortedItems
            ? sortedItems.map((item) => {
                return (
                  <CartItem
                    key={item.id}
                    item={item}
                    type="preview"
                    currencyCode={cart.currency_code}
                  />
                )
              })
            : repeat(5).map((i) => {
                return <SkeletonLineItem key={i} />
              })}
        </Table.Body>
      </Table>
    </div>
  )
}
