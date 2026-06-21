import { TwoStepCheckout } from "../components/two-step-checkout"
import type { CheckoutContentSectionProps } from "../types"

import { CheckoutEmptyStateSection } from "./checkout-empty-state-section"

export function CheckoutContentSection({
  cart,
  customer,
}: CheckoutContentSectionProps) {
  if (!cart?.items?.length) {
    return <CheckoutEmptyStateSection />
  }

  return <TwoStepCheckout cart={cart} customer={customer} />
}
