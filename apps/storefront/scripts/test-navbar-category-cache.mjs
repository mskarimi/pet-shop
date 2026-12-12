import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { createJiti } from "jiti"

const jiti = createJiti(import.meta.url)
const { createNavbarCategoryLoader, getNavbarCategoryAvailability } = jiti(
  "../src/lib/data/navbar-category-loader.ts",
)
const { getCategoryTree } = jiti("../src/lib/util/category-navigation.ts")

const categories = [
  {
    id: "dogs",
    handle: "dogs",
    name: "Dogs",
    parent_category_id: null,
    category_children: [
      {
        id: "dog-food",
        handle: "dog-food",
        name: "Dog food",
        parent_category_id: "dogs",
        category_children: [],
      },
    ],
  },
  {
    id: "cats",
    handle: "cats",
    name: "Cats",
    parent_category_id: null,
    category_children: [],
  },
]

const createLoader = (loadCategories) =>
  createNavbarCategoryLoader({
    listCategories: loadCategories,
    getCategoryTree,
  })

test("returns a structured category tree after a successful request", async () => {
  const tree = await createLoader(async () => categories)()

  assert.deepEqual(
    tree.map((category) => category.id),
    ["dogs", "cats"],
  )
  assert.deepEqual(
    tree[0].category_children?.map((category) => category.id),
    ["dog-food"],
  )
})

test("treats a successful empty response as valid category data", async () => {
  assert.deepEqual(await createLoader(async () => [])(), [])
})

test("throws for an upstream failure instead of returning an empty dataset", async () => {
  await assert.rejects(
    createLoader(async () => {
      throw new Error("offline")
    })(),
  )
})

test("uses the intentional Navbar fallback only when the cached loader fails cold", async () => {
  assert.deepEqual(
    await getNavbarCategoryAvailability(
      async () => {
        throw new Error("cache unavailable")
      },
      () => undefined,
    ),
    { kind: "fallback", categories: [] },
  )
})

test("uses one deterministic, one-hour Next cache contract", () => {
  const source = readFileSync(
    new URL("../src/lib/data/navbar-categories.ts", import.meta.url),
    "utf8",
  )
  assert.match(source, /NAVBAR_CATEGORY_CACHE_KEY = "navbar-categories-v1"/)
  assert.match(source, /NAVBAR_CATEGORY_REVALIDATE_SECONDS = 3600/)
  assert.match(source, /unstable_cache\(/)
  assert.match(source, /\[NAVBAR_CATEGORY_CACHE_KEY\]/)
  assert.doesNotMatch(source, /cookies\(|headers\(|cart|pathname|session/i)
})

test("repeated tree transformations preserve the root structure and input", () => {
  const original = structuredClone(categories)
  const first = getCategoryTree(categories)
  const second = getCategoryTree(categories)

  assert.deepEqual(first, second)
  assert.deepEqual(categories, original)
})

test("Nav consumes the shared availability boundary while CategoryNavigation owns only UI", () => {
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

  assert.match(navSource, /getNavbarCategoryAvailability\(\)/)
  assert.match(navSource, /<CategoryNavigation categories=\{categories\}/)
  assert.doesNotMatch(
    clientSource,
    /listCategories|useQuery|router\.refresh|fetch\(/,
  )
})
