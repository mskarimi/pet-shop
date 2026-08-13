"use client"

import { ServerErrorState, type ServerErrorCopy } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"

type MainErrorProps = {
  error: Error & { digest?: string }
  reset: () => void
}

export default function MainError({ error: _error, reset }: MainErrorProps) {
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
