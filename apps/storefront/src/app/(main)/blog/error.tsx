"use client"

import { ServerErrorState, type ServerErrorCopy } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"

type BlogErrorProps = {
  error: Error & { digest?: string }
  reset: () => void
}

export default function BlogError({
  error: _error,
  reset,
}: BlogErrorProps) {
  const { t } = useTranslate()

  const copy: ServerErrorCopy = {
    eyebrow: t("serverError.eyebrow"),
    visualLabel: t("serverError.visualLabel"),
    heading: t("serverError.heading"),
    description: t("serverError.description"),
    retry: t("serverError.retry"),
    home: t("serverError.home"),
  }

  return <ServerErrorState copy={copy} reset={reset} />
}
