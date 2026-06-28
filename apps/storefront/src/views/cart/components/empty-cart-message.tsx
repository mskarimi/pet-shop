import { Button } from "@components/ui"
import { t } from "@lib/i18n"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

export function EmptyCartMessage() {
  return (
    <div
      className="grid min-h-[520px] place-items-center rounded-[2rem] bg-white p-6 pb-[calc(2rem+env(safe-area-inset-bottom))] text-center shadow-sm ring-1 ring-slate-100"
      data-testid="empty-cart-message"
      dir="rtl"
    >
      <div className="max-w-xl">
        <div className="mx-auto mb-6 grid size-24 place-items-center rounded-full bg-emerald-50 text-5xl">
          🛒
        </div>
        <p className="mb-3 text-xs font-black uppercase tracking-[0.22em] text-emerald-600">
          {t("cart.eyebrow")}
        </p>
        <h1 className="text-3xl font-black tracking-tight text-slate-950 md:text-4xl">
          {t("cart.empty")}
        </h1>
        <p className="mx-auto mt-4 max-w-md text-sm font-medium leading-7 text-slate-500 md:text-base">
          {t("cart.emptyDescription")}
        </p>
        <div className="mt-8 flex justify-center">
          <Button asChild size="lg">
            <LocalizedClientLink href="/categories">
              {t("cart.exploreProducts")}
            </LocalizedClientLink>
          </Button>
        </div>
      </div>
    </div>
  )
}
