import { CheckoutContentSection, CheckoutHeroSection } from "./sections"

export function CheckoutView() {
  return (
    <main className="w-full px-0 py-6 md:px-6 md:py-8">
      <CheckoutHeroSection />
      <CheckoutContentSection />
    </main>
  )
}
