import { CheckoutContentSection, CheckoutHeroSection } from "./sections"
import type { CheckoutViewProps } from "./types"

export function CheckoutView({ cart, customer }: CheckoutViewProps) {
  return (
    <main className="w-full bg-slate-50 px-0 py-6 small:px-6 small:py-8">
      <CheckoutHeroSection />
      <CheckoutContentSection cart={cart} customer={customer} />
    </main>
  )
}
