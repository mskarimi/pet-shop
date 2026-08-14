import { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { retrieveCustomer } from "@lib/data/customer"
import { t } from "@lib/i18n"
import Spinner from "@modules/common/icons/spinner"

export const metadata: Metadata = {
  title: t("metadata.profile.title"),
  description: t("metadata.profile.description"),
}

export default async function AccountDashboardIndex() {
  const customer = await retrieveCustomer().catch(() => null)

  if (!customer) {
    notFound()
  }

  redirect("/account/profile")

  // return (
  //   <div className="flex items-center justify-center h-[60vh] w-full max-h-full text-ui-fg-base">
  //     <Spinner size={36} />
  //   </div>
  // )
}
