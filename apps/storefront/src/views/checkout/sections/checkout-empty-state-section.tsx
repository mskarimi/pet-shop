import { t } from "@lib/i18n"

export function CheckoutEmptyStateSection() {
  return (
    <div className="rounded-[2rem] bg-white p-8 text-center shadow-sm ring-1 ring-slate-100">
      <h2 className="text-xl font-black text-slate-950">{t("cart.empty")}</h2>
      <p className="mt-3 text-sm leading-6 text-slate-500">
        {t("cart.emptyDescription")}
      </p>
    </div>
  )
}
