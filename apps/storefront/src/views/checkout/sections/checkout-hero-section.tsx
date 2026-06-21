import { t } from "@lib/i18n"

export function CheckoutHeroSection() {
  return (
    <div className="mb-6 rounded-[2rem] bg-gradient-to-l from-emerald-50 via-white to-white p-5 shadow-sm ring-1 ring-slate-100 small:p-7">
      <p className="mb-2 text-xs font-black uppercase tracking-[0.22em] text-emerald-600">
        {t("checkout.eyebrow")}
      </p>
      <h1 className="text-2xl font-black tracking-tight text-slate-950 small:text-4xl">
        {t("checkout.title")}
      </h1>
      <p className="mt-2 text-sm font-medium leading-6 text-slate-500">
        {t("checkout.description")}
      </p>
    </div>
  )
}
