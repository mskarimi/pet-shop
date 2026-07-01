import { Metadata } from "next"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { t } from "@lib/i18n"
import { createQueryClient } from "@lib/react-query"
import { OrdersView } from "@views/orders"

export const metadata: Metadata = {
  title: t("metadata.orders.title"),
  description: t("metadata.orders.description"),
}

export default async function Orders() {
  const queryClient = createQueryClient()

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <OrdersView />
    </HydrationBoundary>
  )
}
