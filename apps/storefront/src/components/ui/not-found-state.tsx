import { t } from "@lib/i18n"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

import { Button } from "./button"
import { Container } from "./container"
import { Heading } from "./heading"

type NotFoundStateProps = {
  description?: string
}

export function NotFoundState({
  description = t("notFound.body"),
}: NotFoundStateProps) {
  return (
    <div
      className="flex min-h-[calc(100dvh-4rem)] items-center bg-background py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:py-12 md:pb-12"
      dir="rtl"
    >
      <Container size="narrow">
        <section
          aria-labelledby="not-found-title"
          className="mx-auto max-w-2xl overflow-hidden rounded-[2rem] border border-emerald-100 bg-gradient-to-br from-emerald-50 via-card to-amber-50 p-6 text-center shadow-xl shadow-emerald-950/5 ring-1 ring-black/[0.02] small:p-10"
        >
          <div
            className="relative mx-auto mb-6 flex h-24 w-28 items-center justify-center"
            aria-hidden="true"
          >
            <span className="absolute left-2 top-2 size-6 rounded-full bg-primary/20" />
            <span className="absolute right-2 top-2 size-6 rounded-full bg-primary/20" />
            <span className="absolute left-5 top-9 size-5 rounded-full bg-secondary/20" />
            <span className="absolute right-5 top-9 size-5 rounded-full bg-secondary/20" />
            <span className="mt-8 h-12 w-16 rounded-[55%_55%_48%_48%] bg-primary/15" />
          </div>

          <p className="text-xs font-black tracking-[0.2em] text-primary">
            {t("notFound.eyebrow")}
          </p>
          <p
            className="mt-2 text-6xl font-black tracking-tight text-primary small:text-7xl"
            dir="ltr"
            aria-label={t("notFound.visualLabel")}
          >
            404
          </p>
          <Heading id="not-found-title" level="h1" className="mt-4 text-3xl small:text-5xl">
            {t("notFound.heading")}
          </Heading>
          <p className="mx-auto mt-3 max-w-lg text-sm font-medium leading-7 text-muted-foreground small:text-base">
            {description}
          </p>
          <Button asChild size="lg" className="mt-7 w-full small:w-auto">
            <LocalizedClientLink href="/">
              {t("notFound.cta")}
            </LocalizedClientLink>
          </Button>
        </section>
      </Container>
    </div>
  )
}
