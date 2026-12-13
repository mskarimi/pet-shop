import { queryOptions } from "@tanstack/react-query"

import { retrieveCustomer } from "@lib/data/customer"

import { queryKeys } from "./keys"
import { runWithSessionEpoch } from "./session-cache"

export const customerQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.customers.me,
    queryFn: ({ client }) => runWithSessionEpoch(client, retrieveCustomer),
  })
