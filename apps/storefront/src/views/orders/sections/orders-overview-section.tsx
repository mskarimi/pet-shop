import { t } from "@lib/i18n"

import { OrdersList } from "../components"

export function OrdersOverviewSection() {
  return (
    <section className="rounded-[2rem] small:px-6">
      <div className="mb-6 overflow-hidden rounded-[2rem] border border-emerald-100 bg-gradient-to-br from-emerald-600 via-emerald-500 to-teal-400 p-6 text-white shadow-xl shadow-emerald-950/10 small:p-8">
        <div className="flex flex-col gap-6 small:flex-row small:items-end small:justify-between">
          <div className="max-w-2xl text-right">
            <h1 className="mt-2 text-3xl font-black tracking-tight small:text-4xl">
              {t("orders.title")}
            </h1>
            <p className="mt-3 text-sm leading-7 text-white/85 small:text-base">
              {t("orders.description")}
            </p>
          </div>
          <div className="rounded-3xl bg-white/15 px-5 py-4 text-sm font-bold text-white/90 ring-1 ring-white/20 backdrop-blur">
            {t("orders.heroBadge")}
          </div>
        </div>
      </div>
      <OrdersList />
    </section>
  )
}
