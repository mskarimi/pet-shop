"use server"

import {
  MEDUSA_BACKEND_URL,
  MEDUSA_LOCALE,
  MEDUSA_PUBLISHABLE_KEY,
} from "@lib/api/config"
import { IRAN_COUNTRY_CODE } from "@lib/constants"
import { HttpTypes } from "@medusajs/types"
import { regionService } from "@lib/api/services/regions"

let iranRegionCache: HttpTypes.StoreRegion | null = null

export const listRegions = async () => {
  const headers = new Headers({
    "x-medusa-locale": MEDUSA_LOCALE,
  })

  if (MEDUSA_PUBLISHABLE_KEY) {
    headers.set("x-publishable-api-key", MEDUSA_PUBLISHABLE_KEY)
  }

  const response = await fetch(new URL("/store/regions", MEDUSA_BACKEND_URL), {
    cache: "force-cache",
    headers,
  })

  if (!response.ok) {
    throw new Error(`Failed to list regions: ${response.statusText}`)
  }

  const { regions } = (await response.json()) as {
    regions: HttpTypes.StoreRegion[]
  }

  return regions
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
