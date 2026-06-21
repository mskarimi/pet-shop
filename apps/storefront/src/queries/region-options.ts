import { queryOptions } from "@tanstack/react-query"

import { getIranRegion } from "@lib/data/regions"

import { queryKeys } from "./keys"

export const iranRegionQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.regions.iran,
    queryFn: getIranRegion,
  })
