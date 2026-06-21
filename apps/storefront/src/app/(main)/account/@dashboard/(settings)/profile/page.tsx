import { Metadata } from "next"
import { notFound } from "next/navigation"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { t } from "@lib/i18n"
import { createQueryClient } from "@lib/react-query"
import { customerQueryOptions } from "@queries/customer-options"
import { ProfileView } from "@views/profile"

export const metadata: Metadata = {
  title: t("metadata.profile.title"),
  description: t("metadata.profile.description"),
}

export default async function Profile() {
  const queryClient = createQueryClient()
  const customerOptions = customerQueryOptions()

  await queryClient.prefetchQuery(customerOptions)

  const customer = queryClient.getQueryData(customerOptions.queryKey)

  if (!customer) {
    notFound()
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <ProfileView />
    </HydrationBoundary>
  )
}
