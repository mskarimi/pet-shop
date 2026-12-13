import { queryOptions } from "@tanstack/react-query"

import { retrieveCart } from "@lib/data/cart"

import { queryKeys } from "./keys"
import { runWithSessionEpoch } from "./session-cache"

export const currentCartQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.carts.current,
    queryFn: ({ client }) => runWithSessionEpoch(client, () => retrieveCart()),
  })
