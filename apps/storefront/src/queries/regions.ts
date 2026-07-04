"use client"

import { useQuery } from "@tanstack/react-query"
import { regionService } from "@lib/api/services/regions"

import { iranRegionQueryOptions } from "./region-options"
import { queryKeys } from "./keys"

export const useRegionsQuery = () =>
  useQuery({
    queryKey: queryKeys.regions.all,
    queryFn: () => regionService.list(),
  })

export const useRegionQuery = (id: string) =>
  useQuery({
    queryKey: queryKeys.regions.detail(id),
    queryFn: () => regionService.retrieve(id),
    enabled: Boolean(id),
  })

export const useIranRegionQuery = () => useQuery(iranRegionQueryOptions())
