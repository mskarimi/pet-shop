import { Metadata } from "next"
import { notFound } from "next/navigation"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { t } from "@lib/i18n"
import { createQueryClient } from "@lib/react-query"
import { ordersQueryOptions } from "@queries/order-options"
import { ORDERS_PAGE_SIZE } from "@views/orders/constants"
import { OrdersView } from "@views/orders"

export const metadata: Metadata = {
  title: t("metadata.orders.title"),
  description: t("metadata.orders.description"),
}

export default async function Orders() {
  const queryClient = createQueryClient()
  const ordersOptions = ordersQueryOptions({
    limit: ORDERS_PAGE_SIZE,
    offset: 0,
  })

  await queryClient.prefetchQuery(ordersOptions)

  const orders = queryClient.getQueryData(ordersOptions.queryKey)

  if (!orders) {
    notFound()
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <OrdersView />
    </HydrationBoundary>
  )
}
