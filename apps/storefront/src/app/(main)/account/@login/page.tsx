import { Suspense } from "react"
import { Metadata } from "next"

import { t } from "@lib/i18n"
import { AccountView } from "@views/account"

export const metadata: Metadata = {
  title: t("metadata.account.title"),
  description: t("metadata.account.description"),
}

export default function Login() {
  return (
    <Suspense>
      <AccountView />
    </Suspense>
  )
}
