import { CheckoutContentSection, CheckoutHeroSection } from "./sections"

export function CheckoutView() {
  return (
    <main className="w-full bg-slate-50 px-0 py-6 small:px-6 small:py-8">
      <CheckoutHeroSection />
      <CheckoutContentSection />
    </main>
  )
}
