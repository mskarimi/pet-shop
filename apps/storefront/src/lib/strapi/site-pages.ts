import "server-only"

import {
  getPublishedHomePage,
  getPublishedReturnPage,
  getPublishedShippingPage,
} from "./client"
import type { HomePage, PolicyPage } from "./types"

const safe = async <T>(label: string, read: () => Promise<T | null>) => {
  try {
    return await read()
  } catch {
    console.error(`Unable to load ${label} from Strapi`)
    return null
  }
}

export const getHomePageOrNull = (): Promise<HomePage | null> =>
  safe("home page", getPublishedHomePage)

export const getShippingPageOrNull = (): Promise<PolicyPage | null> =>
  safe("shipping page", getPublishedShippingPage)

export const getReturnPageOrNull = (): Promise<PolicyPage | null> =>
  safe("return page", getPublishedReturnPage)
