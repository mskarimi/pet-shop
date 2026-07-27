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
      <section className="rounded-large border border-border bg-muted p-6">
        <Heading level="h1">{t("blog.errorTitle")}</Heading>
        <p className="mt-3 text-muted-foreground">
          {t("blog.errorDescription")}
        </p>
        <Button className="mt-6" onClick={reset}>
          {t("blog.retry")}
        </Button>
      </section>
    </Container>
  )
}
