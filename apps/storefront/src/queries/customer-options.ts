import { queryOptions } from "@tanstack/react-query"

import { retrieveCustomer } from "@lib/data/customer"

import { queryKeys } from "./keys"

export const customerQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.customers.me,
    queryFn: retrieveCustomer,
  })
