"use client"

import { ArrowPath, ExclamationCircle } from "@medusajs/icons"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

import { Button } from "./button"
import { Container } from "./container"
import { Heading } from "./heading"

export type ServerErrorCopy = {
  eyebrow: string
  visualLabel: string
  heading: string
  description: string
  retry: string
  home: string
}

type ServerErrorStateProps = {
  copy: ServerErrorCopy
  reset: () => void
}

export function ServerErrorState({ copy, reset }: ServerErrorStateProps) {
  return (
    <div
      className="flex min-h-[calc(100dvh-4rem)] items-center bg-background py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:py-12 md:pb-12"
      dir="rtl"
    >
      <Container size="narrow">
        <section
          aria-labelledby="server-error-title"
          role="alert"
          className="mx-auto max-w-2xl overflow-hidden rounded-[2rem] border border-primary/20 bg-gradient-to-br from-brand-cream/60 via-card to-muted p-6 text-center shadow-xl shadow-primary/5 ring-1 ring-black/[0.02] small:p-10"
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
            <span className="absolute top-7 flex size-12 items-center justify-center rounded-full bg-card text-primary shadow-sm ring-1 ring-primary/15">
              <ExclamationCircle className="size-6" />
            </span>
          </div>

          <p className="text-xs font-black tracking-[0.2em] text-primary">
            {copy.eyebrow}
          </p>
          <p
            className="mt-2 text-6xl font-black tracking-tight text-primary small:text-7xl"
            dir="ltr"
            aria-label={copy.visualLabel}
          >
            500
          </p>
          <Heading id="server-error-title" level="h1" className="mt-4 text-3xl small:text-5xl">
            {copy.heading}
          </Heading>
          <p className="mx-auto mt-3 max-w-lg text-sm font-medium leading-7 text-muted-foreground small:text-base">
            {copy.description}
          </p>
          <div className="mt-7 flex flex-col gap-3 small:flex-row small:justify-center">
            <Button
              size="lg"
              className="w-full small:w-auto"
              type="button"
              onClick={reset}
            >
              <ArrowPath className="size-5" aria-hidden="true" />
              {copy.retry}
            </Button>
            <Button asChild size="lg" variant="outline" className="w-full small:w-auto">
              <LocalizedClientLink href="/">{copy.home}</LocalizedClientLink>
            </Button>
          </div>
        </section>
      </Container>
    </div>
  )
}
