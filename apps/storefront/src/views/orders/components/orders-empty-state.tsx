import { Button } from "@components/ui"
import { t } from "@lib/i18n"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

export function OrdersEmptyState() {
  return (
    <div
      className="overflow-hidden rounded-[2rem] border border-dashed border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-teal-50 p-8 text-center shadow-sm"
      data-testid="no-orders-container"
    >
      <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-white text-3xl shadow-sm">
        🐾
      </div>
      <h2 className="mt-5 text-2xl font-black tracking-tight text-slate-950">
        {t("orders.empty.title")}
      </h2>
      <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-slate-600">
        {t("orders.empty.description")}
      </p>
      <Button asChild className="mt-6" data-testid="continue-shopping-button">
        <LocalizedClientLink href="/categories">
          {t("orders.empty.cta")}
        </LocalizedClientLink>
      </Button>
    </div>
  )
}
