"use server"

import { sdk } from "@lib/config"
import { IRAN_COUNTRY_CODE } from "@lib/constants"
import { HttpTypes } from "@medusajs/types"
import { getCacheOptions } from "./cookies"

let iranRegionCache: HttpTypes.StoreRegion | null = null

export const listRegions = async () => {
  const next = {
    ...(await getCacheOptions("regions")),
  }

  return await sdk.client
    .fetch<{ regions: HttpTypes.StoreRegion[] }>(`/store/regions`, {
      method: "GET",
      next,
      cache: "force-cache",
    })
    .then(({ regions }) => regions)
}

export const retrieveRegion = async (id: string) => {
  const next = {
    ...(await getCacheOptions(["regions", id].join("-"))),
  }

  return await sdk.client
    .fetch<{ region: HttpTypes.StoreRegion }>(`/store/regions/${id}`, {
      method: "GET",
      next,
      cache: "force-cache",
    })
    .then(({ region }) => region)
}

export const getIranRegion = async () => {
  if (iranRegionCache) {
    return iranRegionCache
  }

  const regions = await listRegions()

  iranRegionCache =
    regions.find((region) =>
      region.countries?.some((country) => country.iso_2 === IRAN_COUNTRY_CODE)
    ) ?? null

  return iranRegionCache
}

export const getRegion = async (_countryCode?: string) => getIranRegion()
