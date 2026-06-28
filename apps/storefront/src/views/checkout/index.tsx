import { CheckoutContentSection, CheckoutHeroSection } from "./sections"

export function CheckoutView() {
  return (
    <main className="w-full overflow-x-hidden bg-slate-50 px-0 py-6 md:px-6 md:py-8">
      <CheckoutHeroSection />
      <CheckoutContentSection />
    </main>
  )
}
