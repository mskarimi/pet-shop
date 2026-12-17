import { t } from "@lib/i18n"

import { WalletContent } from "../components/wallet-content"
import { WalletTopUpAttemptsSection } from "../components/wallet-top-up-attempts-section"
import { WalletTopUpForm } from "../components/wallet-top-up-form"
import { WalletTopUpHistory } from "../components/wallet-top-up-history"

export function WalletOverviewSection() {
  return (
    <section className="rounded-[2rem] small:px-6">
      <div className="mb-6 overflow-hidden rounded-[2rem] border border-emerald-100 bg-gradient-to-br from-emerald-600 via-emerald-500 to-teal-400 p-6 text-white shadow-xl shadow-emerald-950/10 small:p-8">
        <div className="flex flex-col gap-6 small:flex-row small:items-end small:justify-between">
          <div className="max-w-2xl text-right">
            <p className="text-sm font-black text-white/80">
              {t("wallet.eyebrow")}
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight small:text-4xl">
              {t("wallet.title")}
            </h1>
            <p className="mt-3 text-sm leading-7 text-white/85 small:text-base">
              {t("wallet.description")}
            </p>
          </div>
          <div className="rounded-3xl bg-white/15 px-5 py-4 text-sm font-bold text-white/90 ring-1 ring-white/20 backdrop-blur">
            {t("wallet.heroBadge")}
          </div>
        </div>
      </div>
      <div className="space-y-5 pb-24 small:pb-0">
        <WalletContent />
        <WalletTopUpForm />
        <WalletTopUpAttemptsSection />
        <WalletTopUpHistory />
      </div>
    </section>
  )
}
