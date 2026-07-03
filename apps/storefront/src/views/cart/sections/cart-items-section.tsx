import { HttpTypes } from "@medusajs/types"
import { CartItem } from "../components/cart-item"
import { CartItemsSkeleton } from "../components/cart-items-skeleton"

type CartItemsSectionProps = {
  cart?: HttpTypes.StoreCart
}

export function CartItemsSection({ cart }: CartItemsSectionProps) {
  const items = cart?.items

  return (
    <div className="flex flex-col gap-4" data-testid="items-list">
      {items ? (
        items.map((item) => {
          return (
            <CartItem
              key={item.id}
              item={item}
              currencyCode={cart?.currency_code ?? ""}
              cartId={cart?.id}
            />
          )
        })
      ) : (
        <CartItemsSkeleton />
      )}
    </div>
  )
}
