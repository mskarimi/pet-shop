import type { Metadata } from "next"

import { t } from "@lib/i18n"
import { ReturnPolicyPage } from "@views/policies/return-policy-page"

export const metadata: Metadata = {
  title: t("metadata.returnPolicy.title"),
  description: t("metadata.returnPolicy.description"),
}

export default function ReturnsPage() {
  return <ReturnPolicyPage />
}
