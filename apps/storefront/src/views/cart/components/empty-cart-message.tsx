import { Button } from "@components/ui"
import { t } from "@lib/i18n"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

export function EmptyCartMessage() {
  return (
    <div
      className="grid min-h-[22rem] sm:min-h-[30rem] place-items-center rounded-[2rem] bg-white px-4 py-8 sm:p-8 text-center shadow-sm ring-1 ring-slate-100"
      data-testid="empty-cart-message"
      dir="rtl"
    >
      <div className="max-w-xl">
        <div className="mx-auto mb-4 grid size-16 sm:mb-6 sm:size-24 place-items-center rounded-full bg-emerald-50 text-3xl sm:text-5xl">
          🛒
        </div>
        <p className="mb-3 text-xs font-black uppercase tracking-[0.22em] text-emerald-600">
          {t("cart.eyebrow")}
        </p>
        <h1 className="text-2xl font-black md:text-4xl tracking-tight text-slate-950">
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
