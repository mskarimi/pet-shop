import "server-only"

import { randomUUID } from "node:crypto"
import path from "node:path"
import { unstable_cache } from "next/cache"

import { categoryService } from "@lib/api/services/categories"
import {
  createFileNavbarCategorySnapshotStore,
  createNavbarCategoryController,
  type CachedNavbarCategoryEntry,
} from "@lib/data/navbar-category-loader"
import type { NavbarRenderMode } from "@lib/data/navbar-category-snapshot"
import { buildNavbarCategoryTreeWithStats } from "@lib/util/category-navigation"

export const NAVBAR_CATEGORY_CACHE_KEY = "navbar-categories-v1"
export const NAVBAR_CATEGORY_CACHE_TAG = "navbar-categories-v1"
export const NAVBAR_CATEGORY_REVALIDATE_SECONDS = 3600

const NAVBAR_CATEGORY_SNAPSHOT_FILE = path.join(
  process.cwd(),
  ".next",
  "cache",
  "fetch-cache",
  `${NAVBAR_CATEGORY_CACHE_KEY}.snapshot.json`,
)

const logNavbarCategoryEvent = (event: string, details: object = {}) => {
  console.info(JSON.stringify({ event, ...details }))
}

const getNavbarRenderMode = (): NavbarRenderMode =>
  process.env.NEXT_PHASE === "phase-production-build"
    ? "build_prerender"
    : "runtime_server"

const navbarCategoryController = createNavbarCategoryController({
  listCategoryPage: (params) => categoryService.list(params),
  buildNavbarTree: buildNavbarCategoryTreeWithStats,
  createRequestId: () => `navcat_${randomUUID().slice(0, 8)}`,
  onEvent: logNavbarCategoryEvent,
  snapshotStore: createFileNavbarCategorySnapshotStore(
    NAVBAR_CATEGORY_SNAPSHOT_FILE,
  ),
})

export const getCachedNavbarCategories = unstable_cache(
  navbarCategoryController.loadForCache,
  [NAVBAR_CATEGORY_CACHE_KEY],
  {
    revalidate: NAVBAR_CATEGORY_REVALIDATE_SECONDS,
    tags: [NAVBAR_CATEGORY_CACHE_TAG],
  },
)

export const getNavbarCategoryAvailability = async (
  loadCategories: () => Promise<CachedNavbarCategoryEntry> = getCachedNavbarCategories,
) =>
  navbarCategoryController.getAvailability(
    loadCategories,
    getNavbarRenderMode(),
  )

export const refreshNavbarCategories = async (
  loadCategories: () => Promise<CachedNavbarCategoryEntry> = getCachedNavbarCategories,
) => navbarCategoryController.refresh(loadCategories)
