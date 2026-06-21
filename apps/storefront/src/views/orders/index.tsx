import { OrdersOverviewSection } from "./sections"

export function OrdersView() {
  return (
    <main className="w-full" data-testid="orders-page-wrapper">
      <OrdersOverviewSection />
    </main>
  )
}
