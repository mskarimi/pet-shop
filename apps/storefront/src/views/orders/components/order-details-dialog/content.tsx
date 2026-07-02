import type { AccountOrder } from "../../types"
import { ItemsSection } from "./items-section"
import { PaymentSection } from "./payment-section"
import { OrderSummarySection } from "./summary-section"
import { TotalsSection } from "./totals-section"

type OrderDetailsContentProps = {
  order: AccountOrder
}

export function OrderDetailsContent({ order }: OrderDetailsContentProps) {
  return (
    <div className="overflow-y-auto px-5 py-5 pb-20 text-right small:px-6 small:pb-6">
      <OrderSummarySection order={order} />
      <PaymentSection order={order} />
      <ItemsSection order={order} />
      <TotalsSection order={order} />
    </div>
  )
}
