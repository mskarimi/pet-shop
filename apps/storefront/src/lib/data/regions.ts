"use server"

import { IRAN_COUNTRY_CODE } from "@lib/constants"
import { HttpTypes } from "@medusajs/types"
import { regionService } from "@services/regions"

let iranRegionCache: HttpTypes.StoreRegion | null = null

export const listRegions = async () => {
  return await regionService.list().then(({ regions }) => regions)
}

export const retrieveRegion = async (id: string) => {
  return await regionService.retrieve(id).then(({ region }) => region)
}

export const getIranRegion = async () => {
  if (iranRegionCache) {
    return iranRegionCache
  }

  const regions = await listRegions()

  iranRegionCache =
    regions.find((region) =>
      region.countries?.some((country) => country.iso_2 === IRAN_COUNTRY_CODE),
    ) ?? null

  return iranRegionCache
}

export const getRegion = async (_countryCode?: string) => getIranRegion()
