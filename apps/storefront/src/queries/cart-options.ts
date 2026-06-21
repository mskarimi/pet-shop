import { queryOptions } from "@tanstack/react-query"

import { retrieveCart } from "@lib/data/cart"

import { queryKeys } from "./keys"

export const currentCartQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.carts.current,
    queryFn: () => retrieveCart(),
  })
