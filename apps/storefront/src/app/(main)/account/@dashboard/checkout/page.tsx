import { Metadata } from "next"
import { redirect } from "next/navigation"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { retrieveCart } from "@lib/data/cart"
import { retrieveCustomer } from "@lib/data/customer"
import { t } from "@lib/i18n"
import { createQueryClient } from "@lib/react-query"
import { currentCartQueryOptions } from "@queries/cart-options"
import { customerQueryOptions } from "@queries/customer-options"
import { CheckoutView } from "@views/checkout"

export const metadata: Metadata = {
  title: t("metadata.checkout.title"),
  description: t("metadata.checkout.description"),
}

export default async function AccountCheckoutPage() {
  const queryClient = createQueryClient()
  const customerOptions = customerQueryOptions()
  const cartOptions = currentCartQueryOptions()

  await Promise.all([
    queryClient.prefetchQuery(customerOptions),
    queryClient.prefetchQuery(cartOptions),
  ])

  const customer =
    queryClient.getQueryData(customerOptions.queryKey) ??
    (await retrieveCustomer())

  if (!customer) {
    redirect("/account?callbackUrl=/account/checkout")
  }

  const cart =
    queryClient.getQueryData(cartOptions.queryKey) ?? (await retrieveCart())

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <CheckoutView cart={cart} customer={customer} />
    </HydrationBoundary>
  )
}
