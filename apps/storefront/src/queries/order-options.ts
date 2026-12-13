import { keepPreviousData, queryOptions } from "@tanstack/react-query"

import { listOrders } from "@lib/data/orders"
import type { OrderListParams } from "@lib/api/services/orders"

import { queryKeys } from "./keys"
import { runWithSessionEpoch } from "./session-cache"

export const DEFAULT_ORDER_LIST_PARAMS = {
  limit: 20,
  offset: 0,
} satisfies OrderListParams

export const ordersQueryOptions = (
  params: OrderListParams = DEFAULT_ORDER_LIST_PARAMS,
) =>
  queryOptions({
    queryKey: queryKeys.orders.list(params),
    queryFn: ({ client }) =>
      runWithSessionEpoch(client, () =>
        listOrders(params.limit, params.offset, params),
      ),
    placeholderData: keepPreviousData,
  })
