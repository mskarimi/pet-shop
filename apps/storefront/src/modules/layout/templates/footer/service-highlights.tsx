import { t } from "@lib/i18n"
import FastDelivery from "@modules/common/icons/fast-delivery"
import Package from "@modules/common/icons/package"
import Refresh from "@modules/common/icons/refresh"
import type { ReactNode } from "react"

type ServiceHighlight = {
  title: string
  description: string
  icon: ReactNode
}

const highlights: ServiceHighlight[] = [
  {
    title: t("footer.serviceHighlights.originalProducts.title"),
    description: t("footer.serviceHighlights.originalProducts.description"),
    icon: <Package size="22" />,
  },
  {
    title: t("footer.serviceHighlights.easyReturn.title"),
    description: t("footer.serviceHighlights.easyReturn.description"),
    icon: <Refresh size="22" />,
  },
  {
    title: t("footer.serviceHighlights.carefulPackaging.title"),
    description: t("footer.serviceHighlights.carefulPackaging.description"),
    icon: <Package size="22" />,
  },
  {
    title: t("footer.serviceHighlights.fastShipping.title"),
    description: t("footer.serviceHighlights.fastShipping.description"),
    icon: <FastDelivery size="24" />,
  },
]

export const ServiceHighlights = () => (
  <section className="border-b border-border py-6 small:py-8">
    <div className="grid gap-2 rounded-large bg-muted p-2 xsmall:grid-cols-2 small:grid-cols-4 small:gap-px small:p-px">
      {highlights.map((highlight) => (
        <article
          key={highlight.title}
          className="flex min-w-0 items-start gap-3 rounded-rounded bg-card p-4 small:rounded-none small:first:rounded-s-large small:last:rounded-e-large"
        >
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-rounded bg-accent text-primary"
            aria-hidden="true"
          >
            {highlight.icon}
          </span>
          <div className="min-w-0">
            <h3 className="text-small font-medium leading-[1.3rem] text-foreground">
              {highlight.title}
            </h3>
            <p className="mt-1 text-small-regular leading-5 text-muted-foreground">
              {highlight.description}
            </p>
          </div>
        </article>
      ))}
    </div>
  </section>
)
