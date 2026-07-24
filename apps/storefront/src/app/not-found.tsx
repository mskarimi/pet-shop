import { Metadata } from "next"

import { t } from "@lib/i18n"
import { NotFoundState } from "@components/ui/not-found-state"

export const metadata: Metadata = {
  title: t("metadata.notFound.title"),
  description: t("metadata.notFound.description"),
}

export default function NotFound() {
  return <NotFoundState />
}
