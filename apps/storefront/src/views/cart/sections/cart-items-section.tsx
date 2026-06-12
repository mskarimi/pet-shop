import repeat from "@lib/util/repeat"
import { HttpTypes } from "@medusajs/types"
import SkeletonLineItem from "@modules/skeletons/components/skeleton-line-item"
import { CartItem } from "../components/cart-item"

type CartItemsSectionProps = {
  cart?: HttpTypes.StoreCart
}

export function CartItemsSection({ cart }: CartItemsSectionProps) {
  const items = cart?.items
  const sortedItems = items
    ? [...items].sort((a, b) => {
        return (a.created_at ?? "") > (b.created_at ?? "") ? -1 : 1
      })
    : undefined

  return (
    <div className="flex flex-col gap-4" data-testid="items-list">
      {sortedItems
        ? sortedItems.map((item) => {
            return (
              <CartItem
                key={item.id}
                item={item}
                currencyCode={cart?.currency_code ?? ""}
              />
            )
          })
        : repeat(5).map((i) => {
            return <SkeletonLineItem key={i} />
          })}
    </div>
  )
}
