import { Metadata } from "next"
import { redirect } from "next/navigation"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { t } from "@lib/i18n"
import { createQueryClient } from "@lib/react-query"
import { customerQueryOptions } from "@queries/customer-options"
import { CheckoutView } from "@views/checkout"

export const metadata: Metadata = {
  title: t("metadata.checkout.title"),
  description: t("metadata.checkout.description"),
}

export default async function AccountCheckoutPage() {
  const queryClient = createQueryClient()
  const customerOptions = customerQueryOptions()

  await queryClient.prefetchQuery(customerOptions)

  const customer = queryClient.getQueryData(customerOptions.queryKey)

  if (!customer) {
    redirect("/account?callbackUrl=/account/checkout")
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <CheckoutView />
    </HydrationBoundary>
  )
}
