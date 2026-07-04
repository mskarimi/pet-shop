import { WalletOverviewSection } from "./sections/wallet-overview-section"

export function WalletView() {
  return (
    <main className="w-full" data-testid="wallet-page-wrapper">
      <WalletOverviewSection />
    </main>
  )
}
