"use client"
import { Button, Container, Heading } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
export default function BlogError({
  reset,
}: {
  error: Error
  reset: () => void
}) {
  const { t } = useTranslate()
  return (
    <Container className="py-16">
      <section
        role="alert"
        className="rounded-large border border-destructive/30 bg-muted px-5 py-10 text-center small:px-8"
      >
        <span
          aria-hidden="true"
          className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-lg text-accent-foreground"
        >
          !
        </span>
        <Heading level="h1" className="mt-4 text-2xl small:text-3xl">
          {t("blog.errorTitle")}
        </Heading>
        <p className="mx-auto mt-3 max-w-md leading-7 text-muted-foreground">
          {t("blog.errorDescription")}
        </p>
        <Button className="mt-6 min-h-11" onClick={reset}>
          {t("blog.retry")}
        </Button>
      </section>
    </Container>
  )
}
