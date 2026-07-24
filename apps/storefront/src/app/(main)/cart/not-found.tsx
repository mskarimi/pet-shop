import { Metadata } from "next"

import { NotFoundState } from "@components/ui/not-found-state"
import { t } from "@lib/i18n"

export const metadata: Metadata = {
  title: t("metadata.notFound.title"),
  description: t("metadata.notFound.description"),
}

export default function NotFound() {
  return <NotFoundState description={t("notFound.cartBody")} />
}
