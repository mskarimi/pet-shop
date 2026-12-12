import "server-only"

import { unstable_cache } from "next/cache"

import { listCategories } from "@lib/data/categories"
import {
  createNavbarCategoryLoader,
  getNavbarCategoryAvailability as resolveNavbarCategoryAvailability,
} from "@lib/data/navbar-category-loader"
import { getCategoryTree } from "@lib/util/category-navigation"

export const NAVBAR_CATEGORY_CACHE_KEY = "navbar-categories-v1"
export const NAVBAR_CATEGORY_REVALIDATE_SECONDS = 3600

const logNavbarCategoryEvent = (event: string, details: object = {}) => {
  console.info(JSON.stringify({ event, ...details }))
}

const loadNavbarCategories = createNavbarCategoryLoader({
  listCategories,
  getCategoryTree,
  onEvent: logNavbarCategoryEvent,
})

export const getCachedNavbarCategories = unstable_cache(
  loadNavbarCategories,
  [NAVBAR_CATEGORY_CACHE_KEY],
  { revalidate: NAVBAR_CATEGORY_REVALIDATE_SECONDS },
)

export const getNavbarCategoryAvailability = async (
  loadCategories = getCachedNavbarCategories,
) =>
  resolveNavbarCategoryAvailability(loadCategories, () => {
    logNavbarCategoryEvent("navbar_category_fallback_used", {
      reason: "upstream_failure_without_usable_cache",
    })
  })
