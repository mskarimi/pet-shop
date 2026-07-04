"use client"

import { useQuery } from "@tanstack/react-query"

import { locationService } from "@lib/api/services/locations"

import { queryKeys } from "./keys"

export const useProvincesQuery = (enabled = true) =>
  useQuery({
    queryKey: queryKeys.locations.provinces,
    queryFn: () => locationService.listProvinces(),
    enabled,
    staleTime: 1000 * 60 * 30,
  })

export const useCitiesQuery = (provinceCode?: string) =>
  useQuery({
    queryKey: queryKeys.locations.cities(provinceCode),
    queryFn: () => locationService.listCities(provinceCode ?? ""),
    enabled: Boolean(provinceCode),
    staleTime: 1000 * 60 * 30,
  })
