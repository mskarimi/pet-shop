import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import * as fsPromises from "node:fs/promises"
import { hostname, tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { createJiti } from "jiti"

const jiti = createJiti(import.meta.url, {
  alias: {
    "@lib": fileURLToPath(new URL("../src/lib", import.meta.url)),
  },
})

const {
  createFileNavbarCategorySnapshotStore,
  createNavbarCategoryController,
  fetchAllNavbarCategories,
  isUnclassifiedEmptyError,
} = jiti("../src/lib/data/navbar-category-loader.ts")
const {
  NAVBAR_CATEGORY_TTL_MS,
  NAVBAR_REFRESH_RETRY_COOLDOWN_MS,
  applyNavbarRefreshResponse,
  reconcileNavbarSnapshot,
  shouldStartTabReturnRefresh,
} = jiti("../src/lib/data/navbar-category-snapshot.ts")
const {
  buildNavbarCategoryTreeWithStats,
  getCategoryTree,
  getNavbarCategoryTree,
} = jiti("../src/lib/util/category-navigation.ts")

const categories = [
  {
    id: "dogs",
    handle: "dogs",
    name: "Dogs",
    rank: 0,
    parent_category_id: null,
    category_children: [
      {
        id: "dog-food",
        handle: "dog-food",
        name: "Dog food",
        rank: 0,
        parent_category_id: "dogs",
        category_children: [],
      },
    ],
  },
  {
    id: "cats",
    handle: "cats",
    name: "Cats",
    rank: 1,
    parent_category_id: null,
    category_children: [],
  },
]

const createTestController = (overrides = {}) =>
  createNavbarCategoryController({
    listCategoryPage: async () => ({
      product_categories: categories,
      count: categories.length,
      offset: 0,
      limit: 100,
    }),
    buildNavbarTree: buildNavbarCategoryTreeWithStats,
    now: () => 1_700_000_000_000,
    createRequestId: () => "navcat_test01",
    recentCoalesceWindowMs: 0,
    ...overrides,
  })

test("returns a structured category tree with freshness deadline after a successful request", async () => {
  const events = []
  const controller = createTestController({
    onEvent: (event, details) => events.push({ event, details }),
  })

  const availability = await controller.getAvailability(
    controller.loadForCache,
    "runtime_server",
  )

  assert.equal(availability.kind, "categories")
  assert.deepEqual(
    availability.categories.map((category) => category.id),
    ["dogs", "cats"],
  )
  assert.deepEqual(
    availability.categories[0].category_children?.map((child) => child.id),
    ["dog-food"],
  )
  assert.equal(availability.snapshot.state, "populated")
  assert.equal(availability.snapshot.validatedAtMs, 1_700_000_000_000)
  assert.equal(
    availability.snapshot.expiresAtMs,
    1_700_000_000_000 + NAVBAR_CATEGORY_TTL_MS,
  )
  assert.equal(availability.snapshot.serverCacheState, "fresh")
  assert.equal(availability.snapshot.renderMode, "runtime_server")
  assert.equal(events[0].event, "navbar_categories_upstream_request_started")
  assert.equal(events[1].event, "navbar_categories_upstream_request_succeeded")
  assert.equal(events[1].details.page_count, 1)
  assert.equal(events[1].details.raw_category_count, 2)
  assert.equal(events[1].details.root_category_count, 2)
})

test("unclassified empty response is not cached as authoritative and recovers immediately on cold miss", async () => {
  const events = []
  let mode = "empty"
  const controller = createTestController({
    listCategoryPage: async () => ({
      product_categories: mode === "empty" ? [] : categories,
      count: mode === "empty" ? 0 : categories.length,
      offset: 0,
      limit: 100,
    }),
    onEvent: (event, details) => events.push({ event, details }),
  })

  await assert.rejects(
    controller.loadForCache(),
    (error) => isUnclassifiedEmptyError(error),
  )

  const coldAvailability = await controller.getAvailability(
    controller.loadForCache,
    "runtime_server",
  )
  assert.equal(coldAvailability.kind, "unclassified_empty")
  assert.deepEqual(coldAvailability.categories, [])
  assert.equal(coldAvailability.snapshot.state, "unclassified_empty")
  assert.equal(coldAvailability.snapshot.expiresAtMs, null)

  mode = "populated"
  const recovered = await controller.getAvailability(
    controller.loadForCache,
    "runtime_server",
  )
  assert.equal(recovered.kind, "categories")
  assert.deepEqual(
    recovered.categories.map((category) => category.id),
    ["dogs", "cats"],
  )
  assert.ok(
    events.some(
      (entry) => entry.event === "navbar_categories_upstream_empty_unclassified",
    ),
  )
})

test("authoritative empty classification caches empty snapshot and uses generic fallback", async () => {
  const events = []
  const controller = createTestController({
    listCategoryPage: async () => ({
      product_categories: [],
      count: 0,
      offset: 0,
      limit: 100,
    }),
    classifyEmpty: () => "authoritative_empty",
    onEvent: (event, details) => events.push({ event, details }),
  })

  const availability = await controller.getAvailability(
    controller.loadForCache,
    "runtime_server",
  )
  assert.equal(availability.kind, "categories")
  assert.deepEqual(availability.categories, [])
  assert.equal(availability.snapshot.state, "authoritative_empty")
  assert.equal(
    availability.snapshot.expiresAtMs,
    1_700_000_000_000 + NAVBAR_CATEGORY_TTL_MS,
  )

  const refreshed = await controller.refresh(async () => ({
    categories: [],
    state: "authoritative_empty",
    validatedAtMs: 1_700_000_000_000,
    expiresAtMs: 1_700_000_000_000 + NAVBAR_CATEGORY_TTL_MS,
    requestId: "navcat_auth0",
  }))
  assert.equal(refreshed.status, 200)
  assert.equal(refreshed.body.status, "authoritative_empty")
  assert.ok(
    events.some(
      (entry) =>
        entry.event === "navbar_categories_upstream_request_succeeded" &&
        entry.details.empty_classification === "authoritative_empty",
    ),
  )
})

test("upstream failure rejects loadForCache and maps cold availability to cold_fallback without leaking raw errors", async () => {
  const events = []
  const controller = createTestController({
    listCategoryPage: async () => {
      const error = new Error("secret upstream payload details")
      error.status = 503
      throw error
    },
    onEvent: (event, details) => events.push({ event, details }),
  })

  await assert.rejects(controller.loadForCache(), /Navbar category request failed/)
  const cold = await controller.getAvailability(
    async () => {
      throw new Error("Navbar category request failed")
    },
    "runtime_server",
  )
  assert.equal(cold.kind, "fallback")
  assert.equal(cold.snapshot.state, "cold_fallback")
  assert.equal(cold.snapshot.serverCacheState, "cold_fallback")
  assert.equal(
    JSON.stringify(events).includes("secret upstream payload details"),
    false,
  )
  assert.ok(
    events.some(
      (entry) =>
        entry.event === "navbar_categories_upstream_request_failed" &&
        entry.details.status_code === 503 &&
        entry.details.error_kind === "http_error",
    ),
  )
})

test("stale cache entry is surfaced accurately on SSR and refreshed via upstream on refresh()", async () => {
  let currentNow = 1_700_000_000_000 + NAVBAR_CATEGORY_TTL_MS + 5_000
  let upstreamCalls = 0
  const events = []
  const staleEntry = {
    categories: [
      {
        id: "old",
        name: "Old",
        handle: "old",
        rank: 0,
        parent_category_id: null,
        category_children: [],
      },
    ],
    state: "populated",
    validatedAtMs: 1_700_000_000_000,
    expiresAtMs: 1_700_000_000_000 + NAVBAR_CATEGORY_TTL_MS,
    requestId: "navcat_old",
  }

  const controller = createTestController({
    now: () => currentNow,
    listCategoryPage: async () => {
      upstreamCalls += 1
      return {
        product_categories: categories,
        count: categories.length,
        offset: 0,
        limit: 100,
      }
    },
    onEvent: (event, details) => events.push({ event, details }),
  })

  // SSR sees stale entry cleanly without pretending it is fresh.
  const ssrResult = await controller.getAvailability(
    async () => staleEntry,
    "runtime_server",
  )
  assert.equal(ssrResult.snapshot.serverCacheState, "stale")
  assert.ok(
    events.some((entry) => entry.event === "navbar_categories_stale_served"),
  )

  // Refresh ignores the expired cached entry and performs one upstream fetch.
  const refreshResult = await controller.refresh(async () => staleEntry)
  assert.equal(upstreamCalls, 1)
  assert.equal(refreshResult.status, 200)
  assert.equal(refreshResult.body.status, "fresh")
  assert.equal(refreshResult.body.source, "upstream")
  assert.deepEqual(
    refreshResult.body.snapshot.categories.map((category) => category.id),
    ["dogs", "cats"],
  )
  assert.equal(
    refreshResult.body.snapshot.expiresAtMs,
    currentNow + NAVBAR_CATEGORY_TTL_MS,
  )

  // Subsequent refresh before the new deadline hits fresh cache with 0 upstream calls.
  currentNow += 10_000
  const secondRefresh = await controller.refresh(async () => staleEntry)
  assert.equal(upstreamCalls, 1)
  assert.equal(secondRefresh.status, 200)
  assert.equal(secondRefresh.body.source, "cache")
})

test("concurrent expired refreshes coalesce to one upstream request", async () => {
  let upstreamCalls = 0
  let resolveFetch
  const currentNow = 1_700_000_000_000 + NAVBAR_CATEGORY_TTL_MS + 10_000
  const staleEntry = {
    categories: [],
    state: "populated",
    validatedAtMs: 1_700_000_000_000,
    expiresAtMs: 1_700_000_000_000 + NAVBAR_CATEGORY_TTL_MS,
    requestId: "navcat_stale",
  }
  const controller = createTestController({
    now: () => currentNow,
    listCategoryPage: () => {
      upstreamCalls += 1
      return new Promise((resolve) => {
        resolveFetch = resolve
      })
    },
  })

  const p1 = controller.refresh(async () => staleEntry)
  const p2 = controller.refresh(async () => staleEntry)
  const p3 = controller.refresh(async () => staleEntry)

  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(upstreamCalls, 1)

  resolveFetch({
    product_categories: categories,
    count: categories.length,
    offset: 0,
    limit: 100,
  })

  const [r1, r2, r3] = await Promise.all([p1, p2, p3])
  assert.equal(r1.status, 200)
  assert.equal(r2.status, 200)
  assert.equal(r3.status, 200)
})

test("refresh returns 503 upstream_failure on failure and 200 unclassified_empty on empty without advancing deadline", async () => {
  const currentNow = 1_700_000_000_000 + NAVBAR_CATEGORY_TTL_MS + 10_000
  const staleEntry = {
    categories: [
      {
        id: "dogs",
        name: "Dogs",
        handle: "dogs",
        rank: 0,
        parent_category_id: null,
        category_children: [],
      },
    ],
    state: "populated",
    validatedAtMs: 1_700_000_000_000,
    expiresAtMs: 1_700_000_000_000 + NAVBAR_CATEGORY_TTL_MS,
    requestId: "navcat_warm",
  }

  let mode = "503"
  const controller = createTestController({
    now: () => currentNow,
    listCategoryPage: async () => {
      if (mode === "503") {
        const err = new Error("Service Unavailable")
        err.status = 503
        throw err
      }
      return { product_categories: [], count: 0, offset: 0, limit: 100 }
    },
  })

  const failRes = await controller.refresh(async () => staleEntry)
  assert.equal(failRes.status, 503)
  assert.equal(failRes.body.status, "upstream_failure")
  assert.equal(failRes.body.snapshot, null)

  mode = "empty"
  const emptyRes = await controller.refresh(async () => staleEntry)
  assert.equal(emptyRes.status, 200)
  assert.equal(emptyRes.body.status, "unclassified_empty")
  assert.equal(emptyRes.body.snapshot, null)
})

test("paginates past 100 records, keeps all 3 roots in rank order, and prevents orphan promotion (105-record fixture)", async () => {
  const records = []
  // Root 1 + 97 children (depth 1 and depth 2)
  records.push({
    id: "pcat_root_1",
    name: "ریشه اول",
    handle: "root-1",
    rank: 0,
    parent_category_id: null,
    parent_category: null,
    category_children: [
      {
        id: "pcat_child_1_1",
        name: "زیرشاخه ۱-۱",
        handle: "sub-1-1",
        rank: 0,
        parent_category_id: "pcat_root_1",
        category_children: [],
      },
    ],
  })
  records.push({
    id: "pcat_child_1_1",
    name: "زیرشاخه ۱-۱",
    handle: "sub-1-1",
    rank: 0,
    parent_category_id: "pcat_root_1",
    parent_category: { id: "pcat_root_1" },
    category_children: [
      {
        id: "pcat_grandchild_1_1_1",
        name: "زیرشاخه ۱-۱-۱",
        handle: "sub-1-1-1",
        rank: 0,
        parent_category_id: "pcat_child_1_1",
        category_children: [],
      },
    ],
  })
  records.push({
    id: "pcat_grandchild_1_1_1",
    name: "زیرشاخه ۱-۱-۱",
    handle: "sub-1-1-1",
    rank: 0,
    parent_category_id: "pcat_child_1_1",
    parent_category: { id: "pcat_child_1_1" },
    category_children: [],
  })

  for (let i = 3; i < 98; i++) {
    records.push({
      id: `pcat_filler_${i}`,
      name: `زیرشاخه کمکی ${i}`,
      handle: `filler-${i}`,
      rank: i,
      parent_category_id: "pcat_root_1",
      parent_category: { id: "pcat_root_1" },
      category_children: [],
    })
  }

  // Index 98: Root 2
  records.push({
    id: "pcat_root_2",
    name: "ریشه دوم",
    handle: "root-2",
    rank: 1,
    parent_category_id: null,
    parent_category: null,
    category_children: [],
  })

  // Index 99: Child of Root 3 (on page 1 while Root 3 is on page 2)
  records.push({
    id: "pcat_orphan_page1",
    name: "فرزند یتیم",
    handle: "orphan-child",
    rank: 0,
    parent_category_id: "pcat_root_3",
    parent_category: null,
    category_children: [],
  })

  // Index 100: Root 3 (page 2)
  records.push({
    id: "pcat_root_3",
    name: "ریشه سوم",
    handle: "root-3",
    rank: 2,
    parent_category_id: null,
    parent_category: null,
    category_children: [
      {
        id: "pcat_orphan_page1",
        name: "فرزند یتیم",
        handle: "orphan-child",
        rank: 0,
        parent_category_id: "pcat_root_3",
        category_children: [],
      },
    ],
  })

  // Indices 101..104
  for (let i = 101; i < 105; i++) {
    records.push({
      id: `pcat_filler_${i}`,
      name: `زیرشاخه صفحه دوم ${i}`,
      handle: `filler-${i}`,
      rank: i,
      parent_category_id: "pcat_root_3",
      parent_category: { id: "pcat_root_3" },
      category_children: [],
    })
  }

  assert.equal(records.length, 105)

  const pageCalls = []
  const { categories: fetched, pageCount } = await fetchAllNavbarCategories({
    listCategoryPage: async ({ limit, offset }) => {
      pageCalls.push({ limit, offset })
      return {
        product_categories: records.slice(offset, offset + limit),
        count: records.length,
        offset,
        limit,
      }
    },
  })

  assert.equal(pageCount, 2)
  assert.deepEqual(pageCalls, [
    { limit: 100, offset: 0 },
    { limit: 100, offset: 100 },
  ])
  assert.equal(fetched.length, 105)

  const { tree, excludedOrphanCount } = buildNavbarCategoryTreeWithStats(fetched)
  assert.equal(excludedOrphanCount, 0)
  assert.deepEqual(
    tree.map((item) => item.name),
    ["ریشه اول", "ریشه دوم", "ریشه سوم"],
  )
  assert.equal(
    tree[2].category_children?.some((child) => child.id === "pcat_orphan_page1"),
    true,
  )
  assert.equal(
    tree[0].category_children?.[0]?.category_children?.[0]?.id,
    "pcat_grandchild_1_1_1",
  )

  // Missing-parent case 1: omitted parent from later page (only page 1 provided)
  const omittedParentStats = buildNavbarCategoryTreeWithStats(records.slice(0, 100))
  assert.equal(omittedParentStats.excludedOrphanCount, 1)
  assert.deepEqual(
    omittedParentStats.tree.map((item) => item.name),
    ["ریشه اول", "ریشه دوم"],
  )
})

test("missing-parent child under 100 records is never promoted to Header root, while default getCategoryTree stays backward compatible", () => {
  const fixture = [
    {
      id: "cat_a",
      name: "دسته الف",
      handle: "cat-a",
      rank: 0,
      parent_category_id: null,
      category_children: [
        {
          id: "sub_a",
          name: "زیرشاخه الف",
          handle: "sub-a",
          rank: 0,
          parent_category_id: "cat_a",
          category_children: [],
        },
      ],
    },
    {
      id: "cat_b",
      name: "دسته ب",
      handle: "cat-b",
      rank: 1,
      parent_category_id: null,
      category_children: [],
    },
    {
      id: "orphan_under_100",
      name: "فرزند بدون والد",
      handle: "orphan-under-100",
      rank: 0,
      parent_category_id: "missing-parent-999",
      category_children: [],
    },
  ]

  const navbarResult = buildNavbarCategoryTreeWithStats(fixture)
  assert.equal(navbarResult.excludedOrphanCount, 1)
  assert.deepEqual(
    navbarResult.tree.map((item) => item.name),
    ["دسته الف", "دسته ب"],
  )
  assert.deepEqual(
    navbarResult.tree[0].category_children?.map((item) => item.name),
    ["زیرشاخه الف"],
  )

  // Non-Header callers passing a single child category to getCategoryTree([child]) retain prior default behavior.
  const singleChildFallback = getCategoryTree([fixture[2]])
  assert.equal(singleChildFallback.length, 1)
})

test("repeated tree transformations preserve the root structure and input", () => {
  const original = structuredClone(categories)
  const first = getNavbarCategoryTree(categories)
  const second = getNavbarCategoryTree(categories)

  assert.deepEqual(first, second)
  assert.deepEqual(categories, original)
})

test("client snapshot state machine enforces deadline, cooldown, SPA reconciliation, and empty/failure protection", () => {
  const baseValidatedAt = 1_700_000_000_000
  const baseExpiresAt = baseValidatedAt + NAVBAR_CATEGORY_TTL_MS
  const warmSnapshot = {
    categories: [
      {
        id: "dogs",
        name: "سگ",
        handle: "dog",
        rank: 0,
        parent_category_id: null,
        category_children: [],
      },
    ],
    state: "populated",
    validatedAtMs: baseValidatedAt,
    expiresAtMs: baseExpiresAt,
    serverCacheState: "fresh",
    renderMode: "runtime_server",
    requestId: "navcat_1",
  }

  // Return before expiry -> zero refresh
  assert.equal(
    shouldStartTabReturnRefresh({
      snapshot: warmSnapshot,
      nowMs: baseValidatedAt + 600_000,
      isInFlight: false,
      lastFailureAtMs: null,
    }),
    false,
  )

  // Return after expiry -> start refresh
  assert.equal(
    shouldStartTabReturnRefresh({
      snapshot: warmSnapshot,
      nowMs: baseExpiresAt + 1,
      isInFlight: false,
      lastFailureAtMs: null,
    }),
    true,
  )

  // Deduplicate while in flight
  assert.equal(
    shouldStartTabReturnRefresh({
      snapshot: warmSnapshot,
      nowMs: baseExpiresAt + 1,
      isInFlight: true,
      lastFailureAtMs: null,
    }),
    false,
  )

  // Bounded retry cooldown after failure
  const failedAt = baseExpiresAt + 5_000
  assert.equal(
    shouldStartTabReturnRefresh({
      snapshot: warmSnapshot,
      nowMs: failedAt + 2_000,
      isInFlight: false,
      lastFailureAtMs: failedAt,
    }),
    false,
  )
  assert.equal(
    shouldStartTabReturnRefresh({
      snapshot: warmSnapshot,
      nowMs: failedAt + NAVBAR_REFRESH_RETRY_COOLDOWN_MS + 1,
      isInFlight: false,
      lastFailureAtMs: failedAt,
    }),
    true,
  )

  // 503 and unclassified empty preserve warm snapshot and deadline
  const failedApply = applyNavbarRefreshResponse({
    current: warmSnapshot,
    response: {
      status: "upstream_failure",
      snapshot: null,
      source: "upstream",
      requestId: "navcat_err",
    },
    nowMs: baseExpiresAt + 5_000,
  })
  assert.equal(failedApply.failed, true)
  assert.equal(failedApply.outcome, "refresh_failed_preserved")
  assert.deepEqual(failedApply.snapshot, warmSnapshot)

  const emptyApply = applyNavbarRefreshResponse({
    current: warmSnapshot,
    response: {
      status: "unclassified_empty",
      snapshot: null,
      source: "upstream",
      requestId: "navcat_empty",
    },
    nowMs: baseExpiresAt + 5_000,
  })
  assert.equal(emptyApply.failed, true)
  assert.equal(emptyApply.outcome, "unclassified_empty_preserved")
  assert.deepEqual(emptyApply.snapshot, warmSnapshot)

  // Stale response (already expired) cannot advance deadline
  const staleResponseApply = applyNavbarRefreshResponse({
    current: warmSnapshot,
    response: {
      status: "fresh",
      source: "cache",
      requestId: "navcat_stale_resp",
      snapshot: {
        ...warmSnapshot,
        validatedAtMs: baseValidatedAt + 1_000,
        expiresAtMs: baseExpiresAt + 1_000,
      },
    },
    nowMs: baseExpiresAt + 5_000,
  })
  assert.equal(staleResponseApply.failed, true)
  assert.deepEqual(staleResponseApply.snapshot, warmSnapshot)

  // Newer fresh response updates snapshot and deadline
  const newerValidatedAt = baseExpiresAt + 5_000
  const newerSnapshot = {
    categories: [
      {
        id: "alt",
        name: "دسته تازه",
        handle: "fresh-cat",
        rank: 0,
        parent_category_id: null,
        category_children: [],
      },
    ],
    state: "populated",
    validatedAtMs: newerValidatedAt,
    expiresAtMs: newerValidatedAt + NAVBAR_CATEGORY_TTL_MS,
    serverCacheState: "fresh",
    renderMode: "runtime_server",
    requestId: "navcat_2",
  }
  const freshApply = applyNavbarRefreshResponse({
    current: warmSnapshot,
    response: {
      status: "fresh",
      source: "upstream",
      requestId: "navcat_2",
      snapshot: newerSnapshot,
    },
    nowMs: newerValidatedAt + 10,
  })
  assert.equal(freshApply.failed, false)
  assert.equal(freshApply.outcome, "applied_fresh")
  assert.deepEqual(freshApply.snapshot, newerSnapshot)

  // Older prerendered snapshot on SPA navigation cannot overwrite newer validated snapshot
  const olderPrerender = {
    ...warmSnapshot,
    validatedAtMs: baseValidatedAt - 100_000,
    expiresAtMs: baseExpiresAt - 100_000,
    renderMode: "build_prerender",
  }
  assert.deepEqual(
    reconcileNavbarSnapshot(newerSnapshot, olderPrerender),
    newerSnapshot,
  )
})

test("uses one deterministic one-hour Next cache contract and scoped Header boundary", () => {
  const cacheSource = readFileSync(
    new URL("../src/lib/data/navbar-categories.ts", import.meta.url),
    "utf8",
  )
  const navSource = readFileSync(
    new URL("../src/modules/layout/templates/nav/index.tsx", import.meta.url),
    "utf8",
  )
  const clientSource = readFileSync(
    new URL(
      "../src/modules/layout/templates/nav/category-navigation.tsx",
      import.meta.url,
    ),
    "utf8",
  )
  const hookSource = readFileSync(
    new URL(
      "../src/modules/layout/templates/nav/use-navbar-category-refresh.ts",
      import.meta.url,
    ),
    "utf8",
  )
  const routeSource = readFileSync(
    new URL(
      "../src/app/api/app/navigation/categories/route.ts",
      import.meta.url,
    ),
    "utf8",
  )

  assert.match(cacheSource, /NAVBAR_CATEGORY_CACHE_KEY = "navbar-categories-v1"/)
  assert.match(cacheSource, /NAVBAR_CATEGORY_REVALIDATE_SECONDS = 3600/)
  assert.match(cacheSource, /unstable_cache\(/)
  assert.match(cacheSource, /\[NAVBAR_CATEGORY_CACHE_KEY\]/)
  assert.doesNotMatch(cacheSource, /revalidateTag/)
  assert.doesNotMatch(cacheSource, /cookies\(|headers\(|cart|pathname|session/i)

  assert.match(navSource, /getNavbarCategoryAvailability\(\)/)
  assert.match(
    navSource,
    /<CategoryNavigation initialSnapshot=\{snapshot\} \/>/,
  )
  assert.doesNotMatch(
    clientSource,
    /listCategories|useQuery|router\.refresh|fetch\(|setInterval/,
  )
  assert.match(hookSource, /visibilitychange/)
  assert.match(hookSource, /categoryService\s*\.refreshNavbar/)
  assert.doesNotMatch(
    hookSource,
    /router\.refresh|window\.location\.reload|setInterval/,
  )
  assert.match(routeSource, /refreshNavbarCategories\(\)/)
})

test("persists confirmed tab refresh atomically across immediate 503, process restart, and write failures", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "navcat-store-"))
  const snapshotPath = path.join(dir, "navbar-categories-v1.snapshot.json")

  try {
    let currentNow = 1_700_000_000_000
    let mode = "initial"
    const replacement = [
      {
        id: "fresh-root",
        handle: "fresh-root",
        name: "دسته تازه",
        rank: 0,
        parent_category_id: null,
        category_children: [],
      },
    ]

    const listCategoryPage = async () => {
      if (mode === "503") {
        const err = new Error("Service Unavailable")
        err.status = 503
        throw err
      }
      const data = mode === "initial" ? categories : replacement
      return {
        product_categories: data,
        count: data.length,
        offset: 0,
        limit: 100,
      }
    }

    const store1 = createFileNavbarCategorySnapshotStore(snapshotPath)
    const controller1 = createTestController({
      now: () => currentNow,
      listCategoryPage,
      snapshotStore: store1,
    })

    const initialEntry = await controller1.loadForCache()
    assert.deepEqual(
      initialEntry.categories.map((item) => item.id),
      ["dogs", "cats"],
    )

    // Expire and refresh with replacement roots
    currentNow += NAVBAR_CATEGORY_TTL_MS + 5_000
    mode = "replacement"
    const refreshResult = await controller1.refresh(async () => initialEntry)
    assert.equal(refreshResult.status, 200)
    assert.deepEqual(
      refreshResult.body.snapshot.categories.map((item) => item.id),
      ["fresh-root"],
    )

    // Immediate 503: subsequent SSR availability still renders replacement roots even if cached entry was old or failed
    mode = "503"
    const ssrWithOldCache = await controller1.getAvailability(
      async () => initialEntry,
      "runtime_server",
    )
    assert.equal(ssrWithOldCache.kind, "categories")
    assert.equal(ssrWithOldCache.snapshot.serverCacheState, "fresh")
    assert.deepEqual(
      ssrWithOldCache.categories.map((item) => item.id),
      ["fresh-root"],
    )

    const ssrWithFailingLoad = await controller1.getAvailability(
      controller1.loadForCache,
      "runtime_server",
    )
    assert.equal(ssrWithFailingLoad.kind, "categories")
    assert.equal(ssrWithFailingLoad.snapshot.serverCacheState, "fresh")
    assert.deepEqual(
      ssrWithFailingLoad.categories.map((item) => item.id),
      ["fresh-root"],
    )

    // Simulated standalone process restart: new controller instance with empty memory, same file store, API still 503
    const store2 = createFileNavbarCategorySnapshotStore(snapshotPath)
    const controller2 = createTestController({
      now: () => currentNow + 5_000,
      listCategoryPage,
      snapshotStore: store2,
    })
    const restartedAvailability = await controller2.getAvailability(
      controller2.loadForCache,
      "runtime_server",
    )
    assert.equal(restartedAvailability.kind, "categories")
    assert.equal(restartedAvailability.snapshot.serverCacheState, "fresh")
    assert.deepEqual(
      restartedAvailability.categories.map((item) => item.id),
      ["fresh-root"],
    )

    // Failed write during refresh preserves the previous durable snapshot on disk
    const events = []
    const failingWriteStore = {
      read: () => store2.read(),
      write: async () => {
        throw new Error("EROFS: simulated disk failure /secret/path")
      },
    }
    const controller3 = createTestController({
      now: () => currentNow + NAVBAR_CATEGORY_TTL_MS + 10_000,
      listCategoryPage: async () => ({
        product_categories: categories,
        count: categories.length,
        offset: 0,
        limit: 100,
      }),
      snapshotStore: failingWriteStore,
      onEvent: (event, details) => events.push({ event, details }),
    })
    const failedWriteRefresh = await controller3.refresh(
      async () => restartedAvailability.snapshot,
    )
    assert.equal(failedWriteRefresh.status, 503)
    assert.equal(failedWriteRefresh.body.status, "persistence_failure")
    assert.equal(failedWriteRefresh.body.snapshot, null)
    assert.ok(
      events.some(
        (entry) =>
          entry.event === "navbar_categories_snapshot_persist_failed" &&
          entry.details.error_kind === "storage_error",
      ),
    )
    assert.equal(JSON.stringify(events).includes("/secret/path"), false)
    const preservedOnDisk = await store2.read()
    assert.deepEqual(
      preservedOnDisk?.categories.map((item) => item.id),
      ["fresh-root"],
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("rejects incomplete pagination at safety cap when count is absent, while confirmed last pages succeed", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "navcat-cap-"))

  try {
    // 1. Full pages up to cap without count -> reject
    await assert.rejects(
      fetchAllNavbarCategories({
        pageSize: 2,
        maxPages: 2,
        listCategoryPage: async ({ offset }) => ({
          product_categories: [
            { id: `c_${offset}`, name: `C${offset}`, handle: `c-${offset}` },
            {
              id: `c_${offset + 1}`,
              name: `C${offset + 1}`,
              handle: `c-${offset + 1}`,
            },
          ],
          offset,
          limit: 2,
        }),
      }),
      /Navbar category pagination exceeded safety limit/,
    )

    // 2. Full final allowed page WITH matching count -> succeed
    const confirmedFull = await fetchAllNavbarCategories({
      pageSize: 2,
      maxPages: 2,
      listCategoryPage: async ({ offset }) => ({
        product_categories: [
          { id: `c_${offset}`, name: `C${offset}`, handle: `c-${offset}` },
          {
            id: `c_${offset + 1}`,
            name: `C${offset + 1}`,
            handle: `c-${offset + 1}`,
          },
        ],
        count: 4,
        offset,
        limit: 2,
      }),
    })
    assert.equal(confirmedFull.pageCount, 2)
    assert.equal(confirmedFull.categories.length, 4)

    // 3. Short final allowed page without count -> succeed
    const shortLast = await fetchAllNavbarCategories({
      pageSize: 2,
      maxPages: 2,
      listCategoryPage: async ({ offset }) => ({
        product_categories:
          offset === 0
            ? [
                { id: "c_0", name: "C0", handle: "c-0" },
                { id: "c_1", name: "C1", handle: "c-1" },
              ]
            : [{ id: "c_2", name: "C2", handle: "c-2" }],
        offset,
        limit: 2,
      }),
    })
    assert.equal(shortLast.pageCount, 2)
    assert.equal(shortLast.categories.length, 3)

    // 4. Controller refuses to overwrite usable snapshot on incomplete cap
    const store = createFileNavbarCategorySnapshotStore(
      path.join(dir, "snapshot.json"),
    )
    let currentNow = 1_700_000_000_000
    let completeMode = true
    const controller = createTestController({
      now: () => currentNow,
      pageSize: 2,
      maxPages: 2,
      snapshotStore: store,
      listCategoryPage: async ({ offset }) => {
        if (completeMode) {
          return {
            product_categories: categories,
            count: categories.length,
            offset,
            limit: 2,
          }
        }
        return {
          product_categories: [
            { id: `p_${offset}`, name: `P${offset}`, handle: `p-${offset}` },
            {
              id: `p_${offset + 1}`,
              name: `P${offset + 1}`,
              handle: `p-${offset + 1}`,
            },
          ],
          offset,
          limit: 2,
        }
      },
    })

    const warmEntry = await controller.loadForCache()
    currentNow += NAVBAR_CATEGORY_TTL_MS + 1_000
    completeMode = false

    const failedRefresh = await controller.refresh(async () => warmEntry)
    assert.equal(failedRefresh.status, 503)
    assert.equal(failedRefresh.body.status, "upstream_failure")

    const preserved = await controller.getAvailability(
      controller.loadForCache,
      "runtime_server",
    )
    assert.equal(preserved.kind, "categories")
    assert.deepEqual(
      preserved.categories.map((item) => item.id),
      ["dogs", "cats"],
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("correlates upstream failure and unclassified empty attempt IDs across fallback, coalesced refresh responses, and logs", async () => {
  // 1. Cold 503 correlation
  {
    let seq = 0
    const events = []
    const controller = createTestController({
      createRequestId: () => `navcat_attempt_${++seq}`,
      onEvent: (event, details) => events.push({ event, details }),
      listCategoryPage: async () => {
        const err = new Error("sensitive backend body secret-token-123")
        err.status = 503
        throw err
      },
    })

    const availability = await controller.getAvailability(
      controller.loadForCache,
      "runtime_server",
    )
    assert.equal(availability.kind, "fallback")
    assert.equal(availability.snapshot.requestId, "navcat_attempt_1")
    assert.equal(seq, 1)
    assert.deepEqual(
      events.map((entry) => entry.event),
      [
        "navbar_categories_upstream_request_started",
        "navbar_categories_upstream_request_failed",
        "navbar_category_fallback_used",
      ],
    )
    for (const entry of events) {
      assert.equal(entry.details.request_id, "navcat_attempt_1")
    }
    assert.equal(JSON.stringify(events).includes("secret-token-123"), false)
  }

  // 2. Cold unclassified empty correlation
  {
    let seq = 0
    const events = []
    const controller = createTestController({
      createRequestId: () => `navcat_empty_${++seq}`,
      onEvent: (event, details) => events.push({ event, details }),
      listCategoryPage: async () => ({
        product_categories: [],
        count: 0,
        offset: 0,
        limit: 100,
      }),
    })

    const availability = await controller.getAvailability(
      controller.loadForCache,
      "runtime_server",
    )
    assert.equal(availability.kind, "unclassified_empty")
    assert.equal(availability.snapshot.requestId, "navcat_empty_1")
    assert.equal(seq, 1)
    for (const entry of events) {
      assert.equal(entry.details.request_id, "navcat_empty_1")
    }
  }

  // 3. Coalesced concurrent refresh calls hitting 503 share the same upstream attempt ID
  {
    let seq = 0
    let rejectFetch
    const events = []
    const currentNow = 1_700_000_000_000 + NAVBAR_CATEGORY_TTL_MS + 10_000
    const staleEntry = {
      categories: [
        {
          id: "dogs",
          name: "Dogs",
          handle: "dogs",
          rank: 0,
          parent_category_id: null,
          category_children: [],
        },
      ],
      state: "populated",
      validatedAtMs: 1_700_000_000_000,
      expiresAtMs: 1_700_000_000_000 + NAVBAR_CATEGORY_TTL_MS,
      requestId: "navcat_stale",
    }
    const controller = createTestController({
      now: () => currentNow,
      createRequestId: () => `navcat_shared_${++seq}`,
      onEvent: (event, details) => events.push({ event, details }),
      listCategoryPage: () =>
        new Promise((_resolve, reject) => {
          rejectFetch = reject
        }),
    })

    const p1 = controller.refresh(async () => staleEntry)
    const p2 = controller.refresh(async () => staleEntry)
    const p3 = controller.refresh(async () => staleEntry)

    await new Promise((resolve) => setTimeout(resolve, 10))
    const err = new Error("raw upstream 503 body")
    err.status = 503
    rejectFetch(err)

    const [r1, r2, r3] = await Promise.all([p1, p2, p3])
    assert.equal(seq, 1)
    for (const res of [r1, r2, r3]) {
      assert.equal(res.status, 503)
      assert.equal(res.body.requestId, "navcat_shared_1")
      assert.equal(res.headers["X-Navbar-Category-Request-Id"], "navcat_shared_1")
    }
    const completedEvents = events.filter(
      (entry) => entry.event === "navbar_categories_refresh_completed",
    )
    assert.equal(completedEvents.length, 3)
    for (const entry of events) {
      assert.equal(entry.details.request_id, "navcat_shared_1")
    }
  }
})

test("preserves non-Header parent_category.id behavior while Header scopes stricter parent checks and cross-page parents", async () => {
  const parentAndNestedObjChild = [
    {
      id: "parent_1",
      name: "Parent 1",
      handle: "parent-1",
      rank: 0,
      parent_category_id: null,
      category_children: [],
    },
    {
      id: "child_obj_only",
      name: "Child Object Only",
      handle: "child-obj-only",
      rank: 1,
      parent_category_id: null,
      parent_category: { id: "parent_1" },
      category_children: [],
    },
  ]

  // Default helper preserves prior non-Header behavior for Home & category views
  const defaultTree = getCategoryTree(parentAndNestedObjChild)
  assert.deepEqual(
    defaultTree.map((item) => item.id),
    ["parent_1", "child_obj_only"],
  )

  // Header helper nests via parent_category.id when parent exists
  const headerTree = buildNavbarCategoryTreeWithStats(parentAndNestedObjChild)
  assert.equal(headerTree.excludedOrphanCount, 0)
  assert.deepEqual(
    headerTree.tree.map((item) => item.id),
    ["parent_1"],
  )
  assert.deepEqual(
    headerTree.tree[0].category_children?.map((item) => item.id),
    ["child_obj_only"],
  )

  // Header helper excludes orphan when parent_category.id references absent parent
  const orphanObjOnly = buildNavbarCategoryTreeWithStats([
    parentAndNestedObjChild[1],
  ])
  assert.equal(orphanObjOnly.excludedOrphanCount, 1)
  assert.equal(orphanObjOnly.tree.length, 0)

  // Cross-page eligible children (both parent_category_id and parent_category.id) attach when parent arrives on page 2
  const page1 = [
    {
      id: "child_id_p1",
      name: "Child ID P1",
      handle: "child-id-p1",
      rank: 0,
      parent_category_id: "parent_p2",
      category_children: [],
    },
    {
      id: "child_obj_p1",
      name: "Child Obj P1",
      handle: "child-obj-p1",
      rank: 1,
      parent_category_id: null,
      parent_category: { id: "parent_p2" },
      category_children: [],
    },
  ]
  const page2 = [
    {
      id: "parent_p2",
      name: "Parent P2",
      handle: "parent-p2",
      rank: 0,
      parent_category_id: null,
      category_children: [],
    },
  ]

  const { categories: paginated, pageCount } = await fetchAllNavbarCategories({
    pageSize: 2,
    maxPages: 5,
    listCategoryPage: async ({ offset }) => ({
      product_categories: offset === 0 ? page1 : page2,
      count: 3,
      offset,
      limit: 2,
    }),
  })
  assert.equal(pageCount, 2)
  const crossPageTree = buildNavbarCategoryTreeWithStats(paginated)
  assert.equal(crossPageTree.excludedOrphanCount, 0)
  assert.deepEqual(
    crossPageTree.tree.map((item) => item.id),
    ["parent_p2"],
  )
  assert.deepEqual(
    crossPageTree.tree[0].category_children?.map((item) => item.id),
    ["child_id_p1", "child_obj_p1"],
  )
})

const createDeferred = () => {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const seedSnapshotLock = (
  snapshotPath,
  metadata,
  fileName = `${metadata.token}.lock`,
) => {
  const lockDirPath = `${snapshotPath}.lock`
  mkdirSync(lockDirPath, { recursive: true })
  writeFileSync(
    path.join(lockDirPath, fileName),
    typeof metadata === "string" ? metadata : JSON.stringify(metadata),
    "utf8",
  )
  return lockDirPath
}

const readActiveSnapshotLock = (snapshotPath) => {
  const lockDirPath = `${snapshotPath}.lock`
  const entries = readdirSync(lockDirPath)
  assert.equal(entries.length, 1)
  return {
    fileName: entries[0],
    metadata: JSON.parse(
      readFileSync(path.join(lockDirPath, entries[0]), "utf8"),
    ),
  }
}

const makeSnapshotEntry = ({
  id,
  name,
  validatedAtMs,
  requestId,
  extraCount = 0,
  committedBy = "tab_return_refresh",
}) => ({
  categories: [
    {
      id,
      handle: id,
      name,
      rank: 0,
      parent_category_id: null,
      category_children: Array.from({ length: extraCount }, (_, index) => ({
        id: `${id}_child_${index}`,
        handle: `${id}-child-${index}`,
        name: `${name} زیرشاخه ${index}`,
        rank: index,
        parent_category_id: id,
        category_children: [],
      })),
    },
  ],
  state: "populated",
  validatedAtMs,
  expiresAtMs: validatedAtMs + NAVBAR_CATEGORY_TTL_MS,
  requestId,
  committedBy,
})

test("failed durable snapshot write does not report fresh, keeps previous durable snapshot across restart, keeps Header usable, and recovers on retry", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "navcat-persist-fail-"))
  const snapshotPath = path.join(dir, "navbar-categories-v1.snapshot.json")

  try {
    const t0 = 1_700_000_000_000
    let currentNow = t0
    let seq = 0
    let mode = "initial"
    let allowWrite = true
    const events = []

    const s2Categories = [
      {
        id: "unpersisted-root",
        handle: "unpersisted-root",
        name: "دسته ذخیره نشده",
        rank: 0,
        parent_category_id: null,
        category_children: [],
      },
    ]
    const s3Categories = [
      {
        id: "retried-root",
        handle: "retried-root",
        name: "دسته بازیابی شده",
        rank: 0,
        parent_category_id: null,
        category_children: [],
      },
    ]

    const listCategoryPage = async () => {
      if (mode === "503") {
        const err = new Error("Service Unavailable")
        err.status = 503
        throw err
      }
      const data =
        mode === "initial"
          ? categories
          : mode === "s2"
            ? s2Categories
            : s3Categories
      return {
        product_categories: data,
        count: data.length,
        offset: 0,
        limit: 100,
      }
    }

    const baseStore1 = createFileNavbarCategorySnapshotStore(snapshotPath)
    const toggleableStore1 = {
      read: () => baseStore1.read(),
      write: async (entry) => {
        if (!allowWrite) {
          throw new Error("EACCES: simulated failure /secret/store/path")
        }
        return baseStore1.write(entry)
      },
    }

    const controller1 = createTestController({
      now: () => currentNow,
      createRequestId: () => `navcat_fail_${++seq}`,
      listCategoryPage,
      snapshotStore: toggleableStore1,
      onEvent: (event, details) => events.push({ event, details }),
    })

    // Seed initial durable snapshot S1
    const s1Availability = await controller1.getAvailability(
      controller1.loadForCache,
      "runtime_server",
    )
    assert.equal(s1Availability.kind, "categories")
    assert.equal(s1Availability.snapshot.requestId, "navcat_fail_1")
    assert.deepEqual(
      s1Availability.categories.map((item) => item.id),
      ["dogs", "cats"],
    )

    // Expire S1, switch upstream to valid S2, and force persistence failure
    currentNow = t0 + NAVBAR_CATEGORY_TTL_MS + 5_000
    mode = "s2"
    allowWrite = false

    const failedRefresh = await controller1.refresh(
      async () => s1Availability.snapshot,
    )
    assert.equal(failedRefresh.status, 503)
    assert.equal(failedRefresh.body.status, "persistence_failure")
    assert.equal(failedRefresh.body.snapshot, null)
    assert.equal(
      failedRefresh.headers["X-Navbar-Category-Status"],
      "persistence_failure",
    )
    assert.equal(
      failedRefresh.headers["X-Navbar-Category-Request-Id"],
      "navcat_fail_2",
    )
    assert.equal(failedRefresh.body.requestId, "navcat_fail_2")

    // Verify sanitized logs distinguish upstream validation from failed persistence
    const attempt2Events = events.filter(
      (entry) => entry.details?.request_id === "navcat_fail_2",
    )
    assert.deepEqual(
      attempt2Events.map((entry) => entry.event),
      [
        "navbar_categories_upstream_request_started",
        "navbar_categories_upstream_request_succeeded",
        "navbar_categories_snapshot_persist_failed",
        "navbar_categories_refresh_completed",
      ],
    )
    assert.equal(attempt2Events[2].details.error_kind, "storage_error")
    assert.equal(attempt2Events[3].details.outcome, "persistence_failure")
    assert.equal(JSON.stringify(events).includes("/secret/store/path"), false)

    // Mounted Header keeps S1, stays usable, does not advance deadline, and remains retry-eligible after cooldown
    const mountedResult = applyNavbarRefreshResponse({
      current: s1Availability.snapshot,
      response: failedRefresh.body,
      nowMs: currentNow,
    })
    assert.equal(mountedResult.failed, true)
    assert.equal(mountedResult.outcome, "persistence_failed_preserved")
    assert.equal(mountedResult.refreshRequestId, "navcat_fail_2")
    assert.deepEqual(mountedResult.snapshot, s1Availability.snapshot)
    assert.equal(
      shouldStartTabReturnRefresh({
        snapshot: mountedResult.snapshot,
        nowMs: currentNow + 1_000,
        isInFlight: false,
        lastFailureAtMs: currentNow,
      }),
      false,
    )
    assert.equal(
      shouldStartTabReturnRefresh({
        snapshot: mountedResult.snapshot,
        nowMs: currentNow + NAVBAR_REFRESH_RETRY_COOLDOWN_MS + 1,
        isInFlight: false,
        lastFailureAtMs: currentNow,
      }),
      true,
    )

    // Switch upstream to 503: neither same controller nor fresh restarted controller leaks memory-only S2
    mode = "503"
    const sameControllerAfterFail = await controller1.getAvailability(
      controller1.loadForCache,
      "runtime_server",
    )
    assert.equal(sameControllerAfterFail.kind, "categories")
    assert.equal(sameControllerAfterFail.snapshot.requestId, "navcat_fail_1")
    assert.equal(sameControllerAfterFail.snapshot.serverCacheState, "stale")
    assert.deepEqual(
      sameControllerAfterFail.categories.map((item) => item.id),
      ["dogs", "cats"],
    )

    const store2 = createFileNavbarCategorySnapshotStore(snapshotPath)
    const controller2 = createTestController({
      now: () => currentNow + 1_000,
      listCategoryPage,
      snapshotStore: store2,
    })
    const restartedAvailability = await controller2.getAvailability(
      controller2.loadForCache,
      "runtime_server",
    )
    assert.equal(restartedAvailability.kind, "categories")
    assert.equal(restartedAvailability.snapshot.requestId, "navcat_fail_1")
    assert.equal(restartedAvailability.snapshot.serverCacheState, "stale")
    assert.deepEqual(
      restartedAvailability.categories.map((item) => item.id),
      ["dogs", "cats"],
    )

    // Coalesced concurrent callers share the persistence failure and correlated ID
    currentNow += NAVBAR_REFRESH_RETRY_COOLDOWN_MS + 5_000
    mode = "s2"
    const fetchStarted = createDeferred()
    const fetchGate = createDeferred()
    const allReadsDone = createDeferred()
    let readCount = 0
    let coalescedSeq = 0
    const coalescedController = createTestController({
      now: () => currentNow,
      createRequestId: () => `navcat_coal_${++coalescedSeq}`,
      listCategoryPage: async () => {
        fetchStarted.resolve()
        await fetchGate.promise
        return listCategoryPage()
      },
      snapshotStore: {
        read: async () => {
          const entry = await baseStore1.read()
          readCount += 1
          if (readCount >= 4) {
            allReadsDone.resolve()
          }
          return entry
        },
        write: async () => {
          throw new Error("simulated write failure")
        },
      },
    })
    const cp1 = coalescedController.refresh(async () => s1Availability.snapshot)
    const cp2 = coalescedController.refresh(async () => s1Availability.snapshot)
    await Promise.all([fetchStarted.promise, allReadsDone.promise])
    await new Promise((resolve) => setImmediate(resolve))
    fetchGate.resolve()
    const [cr1, cr2] = await Promise.all([cp1, cp2])
    assert.equal(coalescedSeq, 1)
    assert.equal(cr1.status, 503)
    assert.equal(cr2.status, 503)
    assert.equal(cr1.body.status, "persistence_failure")
    assert.equal(cr2.body.status, "persistence_failure")
    assert.equal(cr1.body.requestId, "navcat_coal_1")
    assert.equal(cr2.body.requestId, "navcat_coal_1")

    // Later retry after storage + upstream recovery succeeds and commits S3 durably
    allowWrite = true
    mode = "s3"
    const retryRefresh = await controller1.refresh(
      async () => mountedResult.snapshot,
    )
    assert.equal(retryRefresh.status, 200)
    assert.equal(retryRefresh.body.status, "fresh")
    assert.equal(retryRefresh.body.source, "upstream")
    assert.deepEqual(
      retryRefresh.body.snapshot.categories.map((item) => item.id),
      ["retried-root"],
    )

    const retryApplied = applyNavbarRefreshResponse({
      current: mountedResult.snapshot,
      response: retryRefresh.body,
      nowMs: currentNow + 10,
    })
    assert.equal(retryApplied.failed, false)
    assert.equal(retryApplied.outcome, "applied_fresh")
    assert.equal(
      retryApplied.snapshot.expiresAtMs,
      currentNow + NAVBAR_CATEGORY_TTL_MS,
    )

    // Restarted controller under 503 now recovers committed S3
    mode = "503"
    const controller3 = createTestController({
      now: () => currentNow + 2_000,
      listCategoryPage,
      snapshotStore: createFileNavbarCategorySnapshotStore(snapshotPath),
    })
    const recoveredAfterRetry = await controller3.getAvailability(
      controller3.loadForCache,
      "runtime_server",
    )
    assert.equal(recoveredAfterRetry.kind, "categories")
    assert.equal(recoveredAfterRetry.snapshot.serverCacheState, "fresh")
    assert.deepEqual(
      recoveredAfterRetry.categories.map((item) => item.id),
      ["retried-root"],
    )

    // Cold-start persistence failure (no prior durable snapshot) falls back cleanly and remains retryable
    const coldEvents = []
    const coldController = createTestController({
      now: () => currentNow,
      createRequestId: () => "navcat_cold_persist",
      listCategoryPage: async () => ({
        product_categories: s3Categories,
        count: s3Categories.length,
        offset: 0,
        limit: 100,
      }),
      snapshotStore: {
        read: async () => null,
        write: async () => {
          throw new Error("disk full")
        },
      },
      onEvent: (event, details) => coldEvents.push({ event, details }),
    })
    const coldAvailability = await coldController.getAvailability(
      coldController.loadForCache,
      "runtime_server",
    )
    assert.equal(coldAvailability.kind, "fallback")
    assert.equal(coldAvailability.snapshot.state, "cold_fallback")
    assert.equal(coldAvailability.snapshot.requestId, "navcat_cold_persist")
    assert.ok(
      coldEvents.some(
        (entry) =>
          entry.event === "navbar_category_fallback_used" &&
          entry.details.reason ===
            "snapshot_persistence_failure_without_usable_cache",
      ),
    )
    const coldApplied = applyNavbarRefreshResponse({
      current: coldAvailability.snapshot,
      response: {
        status: "persistence_failure",
        snapshot: null,
        source: "upstream",
        requestId: "navcat_cold_persist",
      },
      nowMs: currentNow,
    })
    assert.equal(coldApplied.outcome, "persistence_failed_cold")
    assert.equal(coldApplied.failed, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("independent writers preserve newest snapshot across reverse completion order, lock contention, failed writes, and stale lock recovery", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "navcat-concurrent-"))
  const snapshotPath = path.join(dir, "navbar-categories-v1.snapshot.json")

  try {
    const oldEntry = makeSnapshotEntry({
      id: "old-large",
      name: "دسته قدیمی",
      validatedAtMs: 1_700_000_001_000,
      requestId: "navcat_old_1000",
      extraCount: 250,
    })
    const newEntry = makeSnapshotEntry({
      id: "new-small",
      name: "دسته جدید",
      validatedAtMs: 1_700_000_002_000,
      requestId: "navcat_new_2000",
      extraCount: 0,
    })

    // 1. Reverse completion order between two independent store instances
    {
      const oldStarted = createDeferred()
      const releaseOld = createDeferred()
      const writerOld = createFileNavbarCategorySnapshotStore(snapshotPath, {
        hooks: {
          beforeLockAcquire: async () => {
            oldStarted.resolve()
            await releaseOld.promise
          },
        },
      })
      const writerNew = createFileNavbarCategorySnapshotStore(snapshotPath)

      const oldPromise = writerOld.write(oldEntry)
      await oldStarted.promise
      await writerNew.write(newEntry)
      releaseOld.resolve()
      await oldPromise

      const freshReader = createFileNavbarCategorySnapshotStore(snapshotPath)
      const persisted = await freshReader.read()
      assert.equal(persisted?.requestId, "navcat_new_2000")
      assert.equal(persisted?.validatedAtMs, newEntry.validatedAtMs)
    }

    // 2. Mutual exclusion across compare-and-publish (old holds lock at beforeRename while new waits)
    {
      rmSync(snapshotPath, { force: true })
      const oldHoldingLock = createDeferred()
      const releaseOldRename = createDeferred()
      let oldLockHeld = false
      let newAcquiredWhileOldHeld = false

      const writerOld = createFileNavbarCategorySnapshotStore(snapshotPath, {
        hooks: {
          afterLockAcquire: () => {
            oldLockHeld = true
          },
          beforeRename: async () => {
            oldHoldingLock.resolve()
            await releaseOldRename.promise
            oldLockHeld = false
          },
        },
      })
      const writerNew = createFileNavbarCategorySnapshotStore(snapshotPath, {
        lockRetryIntervalMs: 5,
        hooks: {
          afterLockAcquire: () => {
            if (oldLockHeld) {
              newAcquiredWhileOldHeld = true
            }
          },
        },
      })

      const oldPromise = writerOld.write(oldEntry)
      await oldHoldingLock.promise
      const newPromise = writerNew.write(newEntry)
      await new Promise((resolve) => setTimeout(resolve, 25))
      assert.equal(newAcquiredWhileOldHeld, false)

      releaseOldRename.resolve()
      await Promise.all([oldPromise, newPromise])

      const freshReader = createFileNavbarCategorySnapshotStore(snapshotPath)
      const persisted = await freshReader.read()
      assert.equal(persisted?.requestId, "navcat_new_2000")
    }

    // 3. Two independent controllers sharing the same snapshot file path with reverse completion order
    {
      rmSync(snapshotPath, { force: true })
      const oldGate = createDeferred()
      const oldStoreStarted = createDeferred()
      const controllerOld = createTestController({
        now: () => oldEntry.validatedAtMs,
        createRequestId: () => "navcat_ctrl_old",
        listCategoryPage: async () => ({
          product_categories: [
            {
              id: "ctrl-old",
              name: "کنترلر قدیمی",
              handle: "ctrl-old",
              rank: 0,
              parent_category_id: null,
              category_children: [],
            },
          ],
          count: 1,
          offset: 0,
          limit: 100,
        }),
        snapshotStore: createFileNavbarCategorySnapshotStore(snapshotPath, {
          hooks: {
            beforeLockAcquire: async () => {
              oldStoreStarted.resolve()
              await oldGate.promise
            },
          },
        }),
      })

      const controllerNew = createTestController({
        now: () => newEntry.validatedAtMs,
        createRequestId: () => "navcat_ctrl_new",
        listCategoryPage: async () => ({
          product_categories: [
            {
              id: "ctrl-new",
              name: "کنترلر جدید",
              handle: "ctrl-new",
              rank: 0,
              parent_category_id: null,
              category_children: [],
            },
          ],
          count: 1,
          offset: 0,
          limit: 100,
        }),
        snapshotStore: createFileNavbarCategorySnapshotStore(snapshotPath),
      })

      const pOld = controllerOld.refresh(async () => ({
        ...oldEntry,
        validatedAtMs: oldEntry.validatedAtMs - NAVBAR_CATEGORY_TTL_MS - 1_000,
        expiresAtMs: oldEntry.validatedAtMs - 1_000,
      }))
      await oldStoreStarted.promise

      const rNew = await controllerNew.refresh(async () => ({
        ...oldEntry,
        validatedAtMs: newEntry.validatedAtMs - NAVBAR_CATEGORY_TTL_MS - 1_000,
        expiresAtMs: newEntry.validatedAtMs - 1_000,
      }))
      assert.equal(rNew.status, 200)

      oldGate.resolve()
      const rOld = await pOld
      assert.equal(rOld.status, 200)

      const controllerReader = createTestController({
        now: () => newEntry.validatedAtMs + 1_000,
        listCategoryPage: async () => {
          const err = new Error("503")
          err.status = 503
          throw err
        },
        snapshotStore: createFileNavbarCategorySnapshotStore(snapshotPath),
      })
      const readBack = await controllerReader.getAvailability(
        controllerReader.loadForCache,
        "runtime_server",
      )
      assert.equal(readBack.snapshot.requestId, "navcat_ctrl_new")
      assert.deepEqual(
        readBack.categories.map((item) => item.id),
        ["ctrl-new"],
      )
    }

    // 4. Failed write preserves last committed usable snapshot and leaves no temp or lock files behind
    {
      rmSync(snapshotPath, { force: true })
      const baseWriter = createFileNavbarCategorySnapshotStore(snapshotPath)
      await baseWriter.write(oldEntry)

      const failingWriter = createFileNavbarCategorySnapshotStore(snapshotPath, {
        hooks: {
          beforeRename: () => {
            throw new Error("EIO: simulated rename failure")
          },
        },
      })

      await assert.rejects(
        failingWriter.write(newEntry),
        /simulated rename failure/,
      )
      const persisted = await baseWriter.read()
      assert.equal(persisted?.requestId, "navcat_old_1000")
      assert.deepEqual(readdirSync(dir), ["navbar-categories-v1.snapshot.json"])
    }

    // 5. Interrupted writer dead-PID lock is reclaimed cleanly without blocking
    {
      seedSnapshotLock(snapshotPath, {
        token: "dead-owner-token",
        pid: 99_999_999,
        hostname: hostname(),
        acquiredAtMs: Date.now(),
      })

      const recoveringWriter = createFileNavbarCategorySnapshotStore(
        snapshotPath,
        {
          lockTimeoutMs: 500,
          lockRetryIntervalMs: 5,
        },
      )
      await recoveringWriter.write(newEntry)
      const persisted = await recoveringWriter.read()
      assert.equal(persisted?.requestId, "navcat_new_2000")
      assert.deepEqual(readdirSync(dir), ["navbar-categories-v1.snapshot.json"])
    }

    // 6. Active live-owner lock contention times out cleanly within bounded timeout and preserves committed snapshot
    {
      rmSync(snapshotPath, { force: true })
      const baseWriter = createFileNavbarCategorySnapshotStore(snapshotPath)
      await baseWriter.write(oldEntry)

      const lockPath = seedSnapshotLock(snapshotPath, {
        token: "live-owner-token",
        pid: process.pid,
        hostname: hostname(),
        acquiredAtMs: Date.now(),
      })

      const contendedWriter = createFileNavbarCategorySnapshotStore(
        snapshotPath,
        {
          lockTimeoutMs: 60,
          staleLockMs: 60_000,
          lockRetryIntervalMs: 10,
        },
      )

      await assert.rejects(
        contendedWriter.write(
          makeSnapshotEntry({
            id: "newer-blocked",
            name: "بلاک شده",
            validatedAtMs: 1_700_000_003_000,
            requestId: "navcat_blocked_3000",
          }),
        ),
        /Timed out acquiring navbar category snapshot lock/,
      )

      const persisted = await baseWriter.read()
      assert.equal(persisted?.requestId, "navcat_old_1000")
      rmSync(lockPath, { recursive: true, force: true })
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("expired live lock owner cannot be overtaken or overwrite a newer snapshot, while genuinely dead owners recover safely", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "navcat-expired-owner-"))
  const snapshotPath = path.join(dir, "navbar-categories-v1.snapshot.json")
  const lockPath = `${snapshotPath}.lock`

  try {
    // Case A: Writer A holds lock past staleLockMs while alive; B waits until A releases, then publishes newer validation
    {
      let wallClockMs = 1_700_000_000_000
      let monoClockMs = 0
      const aPausedBeforeRename = createDeferred()
      const resumeA = createDeferred()
      const bBlocked = createDeferred()
      const allowBRetry = createDeferred()
      let aHoldsLock = false
      let bAcquiredWhileAHeld = false
      let bContendedOnce = false

      const entryA = makeSnapshotEntry({
        id: "expired-old-a",
        name: "دسته قدیمی الف",
        validatedAtMs: 1_700_000_001_000,
        requestId: "navcat_expired_old_a",
        extraCount: 25,
      })
      const entryB = makeSnapshotEntry({
        id: "expired-new-b",
        name: "دسته جدید ب",
        validatedAtMs: 1_700_000_002_000,
        requestId: "navcat_expired_new_b",
      })

      const writerA = createFileNavbarCategorySnapshotStore(snapshotPath, {
        staleLockMs: 10,
        lockTimeoutMs: 5_000,
        lockRetryIntervalMs: 10,
        now: () => wallClockMs,
        monotonicNow: () => monoClockMs,
        sleep: async (ms) => {
          monoClockMs += ms
        },
        hooks: {
          afterLockAcquire: () => {
            aHoldsLock = true
          },
          beforeRename: async () => {
            aPausedBeforeRename.resolve()
            await resumeA.promise
          },
        },
      })

      const writerB = createFileNavbarCategorySnapshotStore(snapshotPath, {
        staleLockMs: 10,
        lockTimeoutMs: 5_000,
        lockRetryIntervalMs: 10,
        now: () => wallClockMs,
        monotonicNow: () => monoClockMs,
        sleep: async (ms) => {
          monoClockMs += ms
        },
        hooks: {
          onLockContention: async () => {
            if (!bContendedOnce) {
              bContendedOnce = true
              bBlocked.resolve()
              await allowBRetry.promise
            }
          },
          afterLockAcquire: () => {
            if (aHoldsLock) {
              bAcquiredWhileAHeld = true
            }
          },
        },
      })

      const aPromise = writerA.write(entryA).finally(() => {
        aHoldsLock = false
      })
      await aPausedBeforeRename.promise

      // Model lock expiry while writer A's process is still alive
      wallClockMs += 60_000

      const bPromise = writerB.write(entryB)
      await bBlocked.promise

      assert.equal(bAcquiredWhileAHeld, false)
      assert.equal(existsSync(lockPath), true)
      const lockDuringContention = readActiveSnapshotLock(snapshotPath).metadata
      assert.equal(lockDuringContention.pid, process.pid)

      // Resume A: A finishes its publication and releases the lock; then B acquires and publishes newer validation
      resumeA.resolve()
      await aPromise
      allowBRetry.resolve()
      await bPromise

      const freshReader = createFileNavbarCategorySnapshotStore(snapshotPath)
      const persisted = await freshReader.read()
      assert.equal(persisted?.requestId, "navcat_expired_new_b")
      assert.equal(persisted?.validatedAtMs, entryB.validatedAtMs)
      assert.deepEqual(readdirSync(dir), ["navbar-categories-v1.snapshot.json"])
    }

    // Case B: Expired live owner causes B to hit bounded timeout while A owns lock, then B publishes cleanly after A releases
    {
      rmSync(snapshotPath, { force: true })
      let wallClockMs = 1_700_000_010_000
      let monoClockMs = 0
      const baseEntry = makeSnapshotEntry({
        id: "base-entry",
        name: "دسته پایه",
        validatedAtMs: 1_700_000_010_000,
        requestId: "navcat_base_0",
      })
      const entryA = makeSnapshotEntry({
        id: "timeout-old-a",
        name: "دسته قدیمی زمان‌دار",
        validatedAtMs: 1_700_000_011_000,
        requestId: "navcat_timeout_old_a",
      })
      const entryB = makeSnapshotEntry({
        id: "timeout-new-b",
        name: "دسته جدید بعد از قفل",
        validatedAtMs: 1_700_000_012_000,
        requestId: "navcat_timeout_new_b",
      })

      const seeder = createFileNavbarCategorySnapshotStore(snapshotPath, {
        now: () => wallClockMs,
      })
      await seeder.write(baseEntry)

      const aPausedBeforeRename = createDeferred()
      const resumeA = createDeferred()
      const writerA = createFileNavbarCategorySnapshotStore(snapshotPath, {
        staleLockMs: 10,
        lockTimeoutMs: 5_000,
        lockRetryIntervalMs: 10,
        now: () => wallClockMs,
        monotonicNow: () => monoClockMs,
        sleep: async (ms) => {
          monoClockMs += ms
        },
        hooks: {
          beforeRename: async () => {
            aPausedBeforeRename.resolve()
            await resumeA.promise
          },
        },
      })

      const writerB = createFileNavbarCategorySnapshotStore(snapshotPath, {
        staleLockMs: 10,
        lockTimeoutMs: 50,
        lockRetryIntervalMs: 10,
        now: () => wallClockMs,
        monotonicNow: () => monoClockMs,
        sleep: async (ms) => {
          monoClockMs += ms
        },
      })

      const aPromise = writerA.write(entryA)
      await aPausedBeforeRename.promise

      wallClockMs += 60_000
      await assert.rejects(
        writerB.write(entryB),
        /Timed out acquiring navbar category snapshot lock/,
      )
      assert.ok(monoClockMs >= 50)

      // Prior snapshot remains preserved while A is still paused
      const midReader = createFileNavbarCategorySnapshotStore(snapshotPath)
      const midPersisted = await midReader.read()
      assert.equal(midPersisted?.requestId, "navcat_base_0")

      // After A finishes and releases the lock, B publishes cleanly
      resumeA.resolve()
      await aPromise

      monoClockMs = 0
      await writerB.write(entryB)

      const finalReader = createFileNavbarCategorySnapshotStore(snapshotPath)
      const finalPersisted = await finalReader.read()
      assert.equal(finalPersisted?.requestId, "navcat_timeout_new_b")
      assert.equal(finalPersisted?.validatedAtMs, entryB.validatedAtMs)
      assert.deepEqual(readdirSync(dir), ["navbar-categories-v1.snapshot.json"])
    }

    // Case C: Recovery after a genuinely dead owner (real exited child PID + concurrent reclaimers + recycled self-PID)
    {
      rmSync(snapshotPath, { force: true })
      const exitedChild = spawnSync(process.execPath, ["-e", ""])
      assert.equal(exitedChild.status, 0)
      const deadPid =
        typeof exitedChild.pid === "number" && exitedChild.pid > 0
          ? exitedChild.pid
          : 99_999_999

      let pidIsDead = false
      try {
        process.kill(deadPid, 0)
      } catch (err) {
        pidIsDead = err?.code === "ESRCH"
      }
      assert.equal(pidIsDead, true)

      const wallClockMs = 1_700_000_020_000
      seedSnapshotLock(snapshotPath, {
        token: "genuinely-dead-owner",
        pid: deadPid,
        hostname: hostname(),
        acquiredAtMs: wallClockMs,
      })

      const oldEntry = makeSnapshotEntry({
        id: "reclaim-old",
        name: "بازیابی قدیمی",
        validatedAtMs: 1_700_000_021_000,
        requestId: "navcat_reclaim_old",
      })
      const newEntry = makeSnapshotEntry({
        id: "reclaim-new",
        name: "بازیابی جدید",
        validatedAtMs: 1_700_000_022_000,
        requestId: "navcat_reclaim_new",
      })

      const bothSawDeadLock = createDeferred()
      const releaseReclaim = createDeferred()
      let reclaimAttemptCount = 0
      let activeInsideCritical = 0
      let maxConcurrentInsideCritical = 0
      let monoOld = 0
      let monoNew = 0

      const makeReclaimer = (getMono, setMono) =>
        createFileNavbarCategorySnapshotStore(snapshotPath, {
          staleLockMs: 60_000,
          lockTimeoutMs: 5_000,
          lockRetryIntervalMs: 10,
          now: () => wallClockMs,
          monotonicNow: getMono,
          sleep: async (ms) => {
            setMono(getMono() + ms)
          },
          hooks: {
            beforeStaleReclaim: async () => {
              reclaimAttemptCount += 1
              if (reclaimAttemptCount === 2) {
                bothSawDeadLock.resolve()
              }
              await releaseReclaim.promise
            },
            afterLockAcquire: () => {
              activeInsideCritical += 1
              maxConcurrentInsideCritical = Math.max(
                maxConcurrentInsideCritical,
                activeInsideCritical,
              )
            },
            beforeRename: async () => {
              await new Promise((resolve) => setTimeout(resolve, 10))
              activeInsideCritical -= 1
            },
          },
        })

      const reclaimerOld = makeReclaimer(
        () => monoOld,
        (v) => {
          monoOld = v
        },
      )
      const reclaimerNew = makeReclaimer(
        () => monoNew,
        (v) => {
          monoNew = v
        },
      )

      const oldPromise = reclaimerOld.write(oldEntry)
      const newPromise = reclaimerNew.write(newEntry)
      await bothSawDeadLock.promise
      releaseReclaim.resolve()
      await Promise.all([oldPromise, newPromise])

      assert.equal(maxConcurrentInsideCritical, 1)
      const reader = createFileNavbarCategorySnapshotStore(snapshotPath)
      const persisted = await reader.read()
      assert.equal(persisted?.requestId, "navcat_reclaim_new")
      assert.deepEqual(readdirSync(dir), ["navbar-categories-v1.snapshot.json"])

      // Recycled self-PID lock (same PID, previous instanceId) also recovers immediately
      seedSnapshotLock(snapshotPath, {
        token: "recycled-self-pid",
        pid: process.pid,
        hostname: hostname(),
        instanceId: "dead-previous-node-instance",
        acquiredAtMs: wallClockMs,
      })
      const newerAfterRestart = makeSnapshotEntry({
        id: "after-self-pid-recycle",
        name: "پس از بازیافت",
        validatedAtMs: 1_700_000_023_000,
        requestId: "navcat_self_recycle_new",
      })
      await createFileNavbarCategorySnapshotStore(snapshotPath, {
        staleLockMs: 60_000,
        lockTimeoutMs: 500,
        now: () => wallClockMs,
      }).write(newerAfterRestart)
      const afterRecycle = await reader.read()
      assert.equal(afterRecycle?.requestId, "navcat_self_recycle_new")
      assert.deepEqual(readdirSync(dir), ["navbar-categories-v1.snapshot.json"])
    }

    // Case D: Prior committed snapshot preserved after failed write
    {
      const reader = createFileNavbarCategorySnapshotStore(snapshotPath)
      const failingWriter = createFileNavbarCategorySnapshotStore(snapshotPath, {
        hooks: {
          beforeRename: () => {
            throw new Error("EIO: simulated failure preserving snapshot")
          },
        },
      })
      await assert.rejects(
        failingWriter.write(
          makeSnapshotEntry({
            id: "failed-write",
            name: "نوشتن ناموفق",
            validatedAtMs: 1_700_000_024_000,
            requestId: "navcat_failed_write",
          }),
        ),
        /simulated failure preserving snapshot/,
      )
      const persisted = await reader.read()
      assert.equal(persisted?.requestId, "navcat_self_recycle_new")
      assert.deepEqual(readdirSync(dir), ["navbar-categories-v1.snapshot.json"])
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("concurrent stale lock recovery cannot remove a replacement live lock or regress committed validation", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "navcat-concurrent-reclaim-"))
  const snapshotPath = path.join(dir, "navbar-categories-v1.snapshot.json")

  try {
    const exitedChild = spawnSync(process.execPath, ["-e", ""])
    assert.equal(exitedChild.status, 0)
    const deadPid =
      typeof exitedChild.pid === "number" && exitedChild.pid > 0
        ? exitedChild.pid
        : 99_999_999

    const spawnDeadOwnerLock = (token = "dead-primary") =>
      seedSnapshotLock(snapshotPath, {
        token,
        pid: deadPid,
        hostname: hostname(),
        acquiredAtMs: 1_700_000_000_000,
      })

    // Subcase A: A/B/C concurrent stale-token removal + primary recovery + publication interleaving
    {
      spawnDeadOwnerLock("dead-primary-abc")

      const entryA = makeSnapshotEntry({
        id: "abc-old-a",
        name: "قدیمی الف",
        validatedAtMs: 1_700_000_001_000,
        requestId: "navcat_abc_old_a",
        extraCount: 25,
      })
      const entryB = makeSnapshotEntry({
        id: "abc-mid-b",
        name: "میانی ب",
        validatedAtMs: 1_700_000_001_500,
        requestId: "navcat_abc_mid_b",
      })
      const entryC = makeSnapshotEntry({
        id: "abc-new-c",
        name: "جدید ج",
        validatedAtMs: 1_700_000_002_000,
        requestId: "navcat_abc_new_c",
      })

      let activeInsideCritical = 0
      let maxConcurrentInsideCritical = 0
      let wallClockMs = 1_700_000_000_000
      let monoA = 0
      let monoB = 0
      let monoC = 0

      const bPausedAtStaleUnlink = createDeferred()
      const resumeBStaleUnlink = createDeferred()
      const bContended = createDeferred()
      const releaseBContention = createDeferred()
      let bSawUnlinkEnoent = false
      let bSawAcquireContention = false
      let bContendedOnce = false

      const cPausedAtStaleUnlink = createDeferred()
      const resumeCStaleUnlink = createDeferred()
      const cContended = createDeferred()
      const releaseCContention = createDeferred()
      let cSawUnlinkEnoent = false
      let cSawAcquireContention = false
      let cContendedOnce = false

      const aPausedBeforeRename = createDeferred()
      const resumeARename = createDeferred()

      const writerB = createFileNavbarCategorySnapshotStore(snapshotPath, {
        lockTimeoutMs: 5_000,
        staleLockMs: 60_000,
        lockRetryIntervalMs: 10,
        now: () => wallClockMs,
        monotonicNow: () => monoB,
        sleep: async (ms) => {
          monoB += ms
        },
        fs: {
          unlink: async (targetPath) => {
            if (String(targetPath).endsWith("dead-primary-abc.lock")) {
              bPausedAtStaleUnlink.resolve()
              await resumeBStaleUnlink.promise
            }
            try {
              return await fsPromises.unlink(targetPath)
            } catch (err) {
              if (
                String(targetPath).endsWith("dead-primary-abc.lock") &&
                err?.code === "ENOENT"
              ) {
                bSawUnlinkEnoent = true
              }
              throw err
            }
          },
          rename: async (src, dst) => {
            try {
              return await fsPromises.rename(src, dst)
            } catch (err) {
              if (
                String(dst) === `${snapshotPath}.lock` &&
                (err?.code === "ENOTEMPTY" || err?.code === "EEXIST")
              ) {
                bSawAcquireContention = true
              }
              throw err
            }
          },
        },
        hooks: {
          afterLockAcquire: () => {
            activeInsideCritical += 1
            maxConcurrentInsideCritical = Math.max(
              maxConcurrentInsideCritical,
              activeInsideCritical,
            )
          },
          beforeRename: () => {
            activeInsideCritical -= 1
          },
          onLockContention: async () => {
            if (!bContendedOnce) {
              bContendedOnce = true
              bContended.resolve()
              await releaseBContention.promise
            }
          },
        },
      })

      const writerC = createFileNavbarCategorySnapshotStore(snapshotPath, {
        lockTimeoutMs: 5_000,
        staleLockMs: 60_000,
        lockRetryIntervalMs: 10,
        now: () => wallClockMs,
        monotonicNow: () => monoC,
        sleep: async (ms) => {
          monoC += ms
        },
        fs: {
          unlink: async (targetPath) => {
            if (String(targetPath).endsWith("dead-primary-abc.lock")) {
              cPausedAtStaleUnlink.resolve()
              await resumeCStaleUnlink.promise
            }
            try {
              return await fsPromises.unlink(targetPath)
            } catch (err) {
              if (
                String(targetPath).endsWith("dead-primary-abc.lock") &&
                err?.code === "ENOENT"
              ) {
                cSawUnlinkEnoent = true
              }
              throw err
            }
          },
          rename: async (src, dst) => {
            try {
              return await fsPromises.rename(src, dst)
            } catch (err) {
              if (
                String(dst) === `${snapshotPath}.lock` &&
                (err?.code === "ENOTEMPTY" || err?.code === "EEXIST")
              ) {
                cSawAcquireContention = true
              }
              throw err
            }
          },
        },
        hooks: {
          afterLockAcquire: () => {
            activeInsideCritical += 1
            maxConcurrentInsideCritical = Math.max(
              maxConcurrentInsideCritical,
              activeInsideCritical,
            )
          },
          beforeRename: () => {
            activeInsideCritical -= 1
          },
          onLockContention: async () => {
            if (!cContendedOnce) {
              cContendedOnce = true
              cContended.resolve()
              await releaseCContention.promise
            }
          },
        },
      })

      const writerA = createFileNavbarCategorySnapshotStore(snapshotPath, {
        lockTimeoutMs: 5_000,
        staleLockMs: 60_000,
        lockRetryIntervalMs: 10,
        now: () => wallClockMs,
        monotonicNow: () => monoA,
        sleep: async (ms) => {
          monoA += ms
        },
        hooks: {
          afterLockAcquire: () => {
            activeInsideCritical += 1
            maxConcurrentInsideCritical = Math.max(
              maxConcurrentInsideCritical,
              activeInsideCritical,
            )
          },
          beforeRename: async () => {
            aPausedBeforeRename.resolve()
            await resumeARename.promise
            activeInsideCritical -= 1
          },
        },
      })

      // 1. B and C both observe dead-primary-abc.lock and pause right before unlinking it
      const bPromise = writerB.write(entryB)
      await bPausedAtStaleUnlink.promise
      const cPromise = writerC.write(entryC)
      await cPausedAtStaleUnlink.promise

      // 2. A removes dead-primary-abc.lock, acquires live lock <tokenA>.lock, and pauses at beforeRename
      const aPromise = writerA.write(entryA)
      await aPausedBeforeRename.promise
      const liveLockA = readActiveSnapshotLock(snapshotPath)
      assert.equal(liveLockA.metadata.pid, process.pid)

      // 3. Resume B: stale unlink hits ENOENT, directory rename fails with ENOTEMPTY, and A's lock remains intact
      resumeBStaleUnlink.resolve()
      await bContended.promise
      assert.equal(bSawUnlinkEnoent, true)
      assert.equal(bSawAcquireContention, true)
      assert.equal(readActiveSnapshotLock(snapshotPath).fileName, liveLockA.fileName)
      assert.equal(maxConcurrentInsideCritical, 1)

      // 4. Resume C: stale unlink hits ENOENT, directory rename fails with ENOTEMPTY, and A's lock remains intact
      resumeCStaleUnlink.resolve()
      await cContended.promise
      assert.equal(cSawUnlinkEnoent, true)
      assert.equal(cSawAcquireContention, true)
      assert.equal(readActiveSnapshotLock(snapshotPath).fileName, liveLockA.fileName)
      assert.equal(maxConcurrentInsideCritical, 1)

      // 5. Resume A, then allow B and C to proceed: C's newest validation wins cleanly
      resumeARename.resolve()
      await aPromise
      releaseBContention.resolve()
      releaseCContention.resolve()
      await Promise.all([bPromise, cPromise])

      assert.equal(maxConcurrentInsideCritical, 1)
      const persisted = await createFileNavbarCategorySnapshotStore(
        snapshotPath,
      ).read()
      assert.equal(persisted?.requestId, "navcat_abc_new_c")
      assert.equal(persisted?.validatedAtMs, entryC.validatedAtMs)
      assert.deepEqual(readdirSync(dir), ["navbar-categories-v1.snapshot.json"])
    }

    // Subcase B: Stale rmdir remover paused after unlinking dead token while A atomically replaces empty lock directory
    {
      rmSync(snapshotPath, { force: true })
      spawnDeadOwnerLock("dead-primary-rmdir")

      let activeInsideCritical = 0
      let maxConcurrentInsideCritical = 0
      let bMono = 0
      let cMono = 0
      let bRmdirEnotempty = false

      const bPausedAtRmdir = createDeferred()
      const resumeBRmdir = createDeferred()
      const bContended = createDeferred()
      const releaseBContention = createDeferred()
      let bContendedOnce = false

      const aPausedBeforeRename = createDeferred()
      const resumeARename = createDeferred()
      const cContended = createDeferred()
      const releaseCContention = createDeferred()
      let cContendedOnce = false

      const writerB = createFileNavbarCategorySnapshotStore(snapshotPath, {
        lockTimeoutMs: 5_000,
        staleLockMs: 60_000,
        lockRetryIntervalMs: 10,
        monotonicNow: () => bMono,
        sleep: async (ms) => {
          bMono += ms
        },
        fs: {
          rmdir: async (targetPath) => {
            if (String(targetPath) === `${snapshotPath}.lock` && !bRmdirEnotempty) {
              bPausedAtRmdir.resolve()
              await resumeBRmdir.promise
            }
            try {
              return await fsPromises.rmdir(targetPath)
            } catch (err) {
              if (err?.code === "ENOTEMPTY") {
                bRmdirEnotempty = true
              }
              throw err
            }
          },
        },
        hooks: {
          afterLockAcquire: () => {
            activeInsideCritical += 1
            maxConcurrentInsideCritical = Math.max(
              maxConcurrentInsideCritical,
              activeInsideCritical,
            )
          },
          beforeRename: () => {
            activeInsideCritical -= 1
          },
          onLockContention: async () => {
            if (!bContendedOnce) {
              bContendedOnce = true
              bContended.resolve()
              await releaseBContention.promise
            }
          },
        },
      })

      const writerA = createFileNavbarCategorySnapshotStore(snapshotPath, {
        lockTimeoutMs: 5_000,
        staleLockMs: 60_000,
        lockRetryIntervalMs: 10,
        hooks: {
          afterLockAcquire: () => {
            activeInsideCritical += 1
            maxConcurrentInsideCritical = Math.max(
              maxConcurrentInsideCritical,
              activeInsideCritical,
            )
          },
          beforeRename: async () => {
            aPausedBeforeRename.resolve()
            await resumeARename.promise
            activeInsideCritical -= 1
          },
        },
      })

      const writerC = createFileNavbarCategorySnapshotStore(snapshotPath, {
        lockTimeoutMs: 5_000,
        staleLockMs: 60_000,
        lockRetryIntervalMs: 10,
        monotonicNow: () => cMono,
        sleep: async (ms) => {
          cMono += ms
        },
        hooks: {
          afterLockAcquire: () => {
            activeInsideCritical += 1
            maxConcurrentInsideCritical = Math.max(
              maxConcurrentInsideCritical,
              activeInsideCritical,
            )
          },
          beforeRename: () => {
            activeInsideCritical -= 1
          },
          onLockContention: async () => {
            if (!cContendedOnce) {
              cContendedOnce = true
              cContended.resolve()
              await releaseCContention.promise
            }
          },
        },
      })

      const entryA = makeSnapshotEntry({
        id: "rmdir-old-a",
        name: "حذف پوشه الف",
        validatedAtMs: 1_700_000_011_000,
        requestId: "navcat_rmdir_old_a",
      })
      const entryB = makeSnapshotEntry({
        id: "rmdir-mid-b",
        name: "حذف پوشه ب",
        validatedAtMs: 1_700_000_011_500,
        requestId: "navcat_rmdir_mid_b",
      })
      const entryC = makeSnapshotEntry({
        id: "rmdir-new-c",
        name: "حذف پوشه ج",
        validatedAtMs: 1_700_000_012_000,
        requestId: "navcat_rmdir_new_c",
      })

      // B unlinks dead token leaving empty lock directory and pauses before rmdir
      const bPromise = writerB.write(entryB)
      await bPausedAtRmdir.promise
      assert.deepEqual(readdirSync(`${snapshotPath}.lock`), [])

      // A atomically replaces the empty lock directory with its live token and pauses at beforeRename
      const aPromise = writerA.write(entryA)
      await aPausedBeforeRename.promise
      const liveLockA = readActiveSnapshotLock(snapshotPath)

      // Resume B's delayed rmdir: kernel refuses with ENOTEMPTY, A's live lock survives
      resumeBRmdir.resolve()
      await bContended.promise
      assert.equal(bRmdirEnotempty, true)
      assert.equal(readActiveSnapshotLock(snapshotPath).fileName, liveLockA.fileName)

      // C contends cleanly while A still holds the lock
      const cPromise = writerC.write(entryC)
      await cContended.promise
      assert.equal(maxConcurrentInsideCritical, 1)

      // Resume A, then release B & C
      resumeARename.resolve()
      await aPromise
      releaseBContention.resolve()
      releaseCContention.resolve()
      await Promise.all([bPromise, cPromise])

      assert.equal(maxConcurrentInsideCritical, 1)
      const persisted = await createFileNavbarCategorySnapshotStore(
        snapshotPath,
      ).read()
      assert.equal(persisted?.requestId, "navcat_rmdir_new_c")
      assert.deepEqual(readdirSync(dir), ["navbar-categories-v1.snapshot.json"])
    }

    // Subcase C: Release rmdir paused after token unlink while next writer acquires lock
    {
      rmSync(snapshotPath, { force: true })
      let activeInsideCritical = 0
      let maxConcurrentInsideCritical = 0
      let aReleaseRmdirEnotempty = false
      const aPausedAtReleaseRmdir = createDeferred()
      const resumeAReleaseRmdir = createDeferred()
      const bPausedBeforeRename = createDeferred()
      const resumeBRename = createDeferred()
      const cContended = createDeferred()
      const releaseCContention = createDeferred()
      let aInRelease = false
      let cContendedOnce = false
      let cMono = 0

      const writerA = createFileNavbarCategorySnapshotStore(snapshotPath, {
        lockTimeoutMs: 5_000,
        fs: {
          unlink: async (targetPath) => {
            aInRelease = true
            return await fsPromises.unlink(targetPath)
          },
          rmdir: async (targetPath) => {
            if (aInRelease && String(targetPath) === `${snapshotPath}.lock`) {
              aPausedAtReleaseRmdir.resolve()
              await resumeAReleaseRmdir.promise
            }
            try {
              return await fsPromises.rmdir(targetPath)
            } catch (err) {
              if (err?.code === "ENOTEMPTY") {
                aReleaseRmdirEnotempty = true
              }
              throw err
            }
          },
        },
        hooks: {
          afterLockAcquire: () => {
            activeInsideCritical += 1
            maxConcurrentInsideCritical = Math.max(
              maxConcurrentInsideCritical,
              activeInsideCritical,
            )
          },
          beforeRename: () => {
            activeInsideCritical -= 1
          },
        },
      })

      const writerB = createFileNavbarCategorySnapshotStore(snapshotPath, {
        lockTimeoutMs: 5_000,
        hooks: {
          afterLockAcquire: () => {
            activeInsideCritical += 1
            maxConcurrentInsideCritical = Math.max(
              maxConcurrentInsideCritical,
              activeInsideCritical,
            )
          },
          beforeRename: async () => {
            bPausedBeforeRename.resolve()
            await resumeBRename.promise
            activeInsideCritical -= 1
          },
        },
      })

      const writerC = createFileNavbarCategorySnapshotStore(snapshotPath, {
        lockTimeoutMs: 5_000,
        lockRetryIntervalMs: 10,
        monotonicNow: () => cMono,
        sleep: async (ms) => {
          cMono += ms
        },
        hooks: {
          afterLockAcquire: () => {
            activeInsideCritical += 1
            maxConcurrentInsideCritical = Math.max(
              maxConcurrentInsideCritical,
              activeInsideCritical,
            )
          },
          beforeRename: () => {
            activeInsideCritical -= 1
          },
          onLockContention: async () => {
            if (!cContendedOnce) {
              cContendedOnce = true
              cContended.resolve()
              await releaseCContention.promise
            }
          },
        },
      })

      const aPromise = writerA.write(
        makeSnapshotEntry({
          id: "rel-a",
          name: "رهاسازی الف",
          validatedAtMs: 1_700_000_021_000,
          requestId: "navcat_rel_a",
        }),
      )
      await aPausedAtReleaseRmdir.promise

      const bPromise = writerB.write(
        makeSnapshotEntry({
          id: "rel-b",
          name: "رهاسازی ب",
          validatedAtMs: 1_700_000_022_000,
          requestId: "navcat_rel_b",
        }),
      )
      await bPausedBeforeRename.promise
      const liveLockB = readActiveSnapshotLock(snapshotPath)

      resumeAReleaseRmdir.resolve()
      await aPromise
      assert.equal(aReleaseRmdirEnotempty, true)
      assert.equal(readActiveSnapshotLock(snapshotPath).fileName, liveLockB.fileName)

      const cPromise = writerC.write(
        makeSnapshotEntry({
          id: "rel-c",
          name: "رهاسازی ج",
          validatedAtMs: 1_700_000_023_000,
          requestId: "navcat_rel_c",
        }),
      )
      await cContended.promise
      assert.equal(maxConcurrentInsideCritical, 1)

      resumeBRename.resolve()
      await bPromise
      releaseCContention.resolve()
      await cPromise

      assert.equal(maxConcurrentInsideCritical, 1)
      const persisted = await createFileNavbarCategorySnapshotStore(
        snapshotPath,
      ).read()
      assert.equal(persisted?.requestId, "navcat_rel_c")
      assert.deepEqual(readdirSync(dir), ["navbar-categories-v1.snapshot.json"])
    }

    // Subcase D: Corrupt lock entry recovery with delayed remover barrier
    {
      rmSync(snapshotPath, { force: true })
      seedSnapshotLock(snapshotPath, "{broken", "corrupt-entry.lock")

      let bMono = 0
      let aMono = 0
      let bCorruptUnlinkEnoent = false
      let activeInsideCritical = 0
      let maxConcurrentInsideCritical = 0

      const bPausedAtCorruptUnlink = createDeferred()
      const resumeBCorruptUnlink = createDeferred()
      const bContended = createDeferred()
      const releaseBContention = createDeferred()
      let bContendedOnce = false
      const aPausedBeforeRename = createDeferred()
      const resumeARename = createDeferred()

      const writerB = createFileNavbarCategorySnapshotStore(snapshotPath, {
        lockTimeoutMs: 5_000,
        staleLockMs: 50,
        lockRetryIntervalMs: 60,
        monotonicNow: () => bMono,
        sleep: async (ms) => {
          bMono += ms
        },
        fs: {
          unlink: async (targetPath) => {
            if (String(targetPath).endsWith("corrupt-entry.lock")) {
              bPausedAtCorruptUnlink.resolve()
              await resumeBCorruptUnlink.promise
            }
            try {
              return await fsPromises.unlink(targetPath)
            } catch (err) {
              if (
                String(targetPath).endsWith("corrupt-entry.lock") &&
                err?.code === "ENOENT"
              ) {
                bCorruptUnlinkEnoent = true
              }
              throw err
            }
          },
        },
        hooks: {
          afterLockAcquire: () => {
            activeInsideCritical += 1
            maxConcurrentInsideCritical = Math.max(
              maxConcurrentInsideCritical,
              activeInsideCritical,
            )
          },
          beforeRename: () => {
            activeInsideCritical -= 1
          },
          onLockContention: async () => {
            if (bCorruptUnlinkEnoent && !bContendedOnce) {
              bContendedOnce = true
              bContended.resolve()
              await releaseBContention.promise
            }
          },
        },
      })

      const writerA = createFileNavbarCategorySnapshotStore(snapshotPath, {
        lockTimeoutMs: 5_000,
        staleLockMs: 50,
        lockRetryIntervalMs: 60,
        monotonicNow: () => aMono,
        sleep: async (ms) => {
          aMono += ms
        },
        hooks: {
          afterLockAcquire: () => {
            activeInsideCritical += 1
            maxConcurrentInsideCritical = Math.max(
              maxConcurrentInsideCritical,
              activeInsideCritical,
            )
          },
          beforeRename: async () => {
            aPausedBeforeRename.resolve()
            await resumeARename.promise
            activeInsideCritical -= 1
          },
        },
      })

      const bPromise = writerB.write(
        makeSnapshotEntry({
          id: "corrupt-new-b",
          name: "خراب ب",
          validatedAtMs: 1_700_000_032_000,
          requestId: "navcat_corrupt_new_b",
        }),
      )
      await bPausedAtCorruptUnlink.promise

      const aPromise = writerA.write(
        makeSnapshotEntry({
          id: "corrupt-old-a",
          name: "خراب الف",
          validatedAtMs: 1_700_000_031_000,
          requestId: "navcat_corrupt_old_a",
        }),
      )
      await aPausedBeforeRename.promise
      const liveLockA = readActiveSnapshotLock(snapshotPath)

      resumeBCorruptUnlink.resolve()
      await bContended.promise
      assert.equal(bCorruptUnlinkEnoent, true)
      assert.equal(readActiveSnapshotLock(snapshotPath).fileName, liveLockA.fileName)
      assert.equal(maxConcurrentInsideCritical, 1)

      resumeARename.resolve()
      await aPromise
      releaseBContention.resolve()
      await bPromise

      assert.equal(maxConcurrentInsideCritical, 1)
      const persisted = await createFileNavbarCategorySnapshotStore(
        snapshotPath,
      ).read()
      assert.equal(persisted?.requestId, "navcat_corrupt_new_b")
      assert.deepEqual(readdirSync(dir), ["navbar-categories-v1.snapshot.json"])
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
