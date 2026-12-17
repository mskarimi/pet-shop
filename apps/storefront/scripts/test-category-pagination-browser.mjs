// Run from the storefront with PLAYWRIGHT_MODULE pointing to a local Playwright installation.
import assert from "node:assert/strict"
import { once } from "node:events"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { setTimeout as delay } from "node:timers/promises"
import { startFixtureStorefront } from "./browser-fixture-storefront.mjs"

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")
const strings = require("../src/lib/i18n/locales/fa/common.json")

async function listen(server) {
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return server.address().port
}

const region = {
  id: "reg_iran",
  name: "Iran",
  currency_code: "irr",
  countries: [{ iso_2: "ir", display_name: "Iran" }],
}

const dogsCategory = {
  id: "pcat_dogs",
  name: "سگ",
  handle: "dogs",
  rank: 0,
  parent_category_id: null,
  parent_category: null,
  category_children: [],
  products: [],
}

const catsCategory = {
  id: "pcat_cats",
  name: "گربه",
  handle: "cats",
  rank: 1,
  parent_category_id: null,
  parent_category: null,
  category_children: [],
  products: [],
}

const allCategories = [dogsCategory, catsCategory]

function makeProduct({
  id,
  title,
  handle,
  categoryId,
  createdAt,
  variants,
}) {
  return {
    id,
    title,
    handle,
    category_id: categoryId,
    created_at: createdAt,
    variants,
  }
}

function makeVariant(id, amount, { manageInventory = false, inventoryQuantity = 10, allowBackorder = false } = {}) {
  return {
    id,
    title: id,
    manage_inventory: manageInventory,
    allow_backorder: allowBackorder,
    inventory_quantity: inventoryQuantity,
    calculated_price:
      amount == null
        ? null
        : {
            calculated_amount: amount,
            original_amount: amount,
            currency_code: "irr",
            calculated_price: { price_list_type: "default" },
          },
  }
}

// 18 dog products across 2 pages (12 + 6 partial page), covering equal timestamps,
// equal prices, cheaper unavailable variant, and unpriced/unavailable variants last.
const dogProducts = [
  // Equal newest timestamps (broken by id ASC: prod_dog_01 before prod_dog_02)
  makeProduct({
    id: "prod_dog_01",
    title: "Dog 01",
    handle: "dog-01",
    categoryId: "pcat_dogs",
    createdAt: "2026-06-20T00:00:00.000Z",
    variants: [makeVariant("v_dog_01", 900_000)],
  }),
  makeProduct({
    id: "prod_dog_02",
    title: "Dog 02",
    handle: "dog-02",
    categoryId: "pcat_dogs",
    createdAt: "2026-06-20T00:00:00.000Z",
    variants: [makeVariant("v_dog_02", 850_000)],
  }),
  // Cheaper OOS variant (10_000) + pricier available variant (550_000) -> ranks at 550_000
  makeProduct({
    id: "prod_dog_03",
    title: "Dog 03 Cheaper OOS",
    handle: "dog-03",
    categoryId: "pcat_dogs",
    createdAt: "2026-06-19T00:00:00.000Z",
    variants: [
      makeVariant("v_dog_03_oos", 10_000, { manageInventory: true, inventoryQuantity: 0 }),
      makeVariant("v_dog_03_avail", 550_000, { manageInventory: true, inventoryQuantity: 4 }),
    ],
  }),
  // Equal prices (400_000) broken by id ASC
  makeProduct({
    id: "prod_dog_04",
    title: "Dog 04 Tie Price",
    handle: "dog-04",
    categoryId: "pcat_dogs",
    createdAt: "2026-06-18T00:00:00.000Z",
    variants: [makeVariant("v_dog_04", 400_000)],
  }),
  makeProduct({
    id: "prod_dog_05",
    title: "Dog 05 Tie Price",
    handle: "dog-05",
    categoryId: "pcat_dogs",
    createdAt: "2026-06-17T00:00:00.000Z",
    variants: [makeVariant("v_dog_05", 400_000)],
  }),
  // Two products with no priced purchasable variant -> always last (indices 16, 17)
  makeProduct({
    id: "prod_dog_06",
    title: "Dog 06 All OOS",
    handle: "dog-06",
    categoryId: "pcat_dogs",
    createdAt: "2026-06-16T00:00:00.000Z",
    variants: [makeVariant("v_dog_06", 5_000, { manageInventory: true, inventoryQuantity: 0 })],
  }),
  makeProduct({
    id: "prod_dog_07",
    title: "Dog 07 Unpriced",
    handle: "dog-07",
    categoryId: "pcat_dogs",
    createdAt: "2026-06-15T00:00:00.000Z",
    variants: [makeVariant("v_dog_07", null)],
  }),
  ...Array.from({ length: 11 }, (_, idx) => {
    const num = idx + 8 // 08..18
    const padded = String(num).padStart(2, "0")
    // Spread prices cleanly across the 18 products
    const amounts = [
      100_000, 150_000, 200_000, 250_000, 300_000, 350_000,
      450_000, 500_000, 600_000, 700_000, 800_000,
    ]
    return makeProduct({
      id: `prod_dog_${padded}`,
      title: `Dog ${padded}`,
      handle: `dog-${padded}`,
      categoryId: "pcat_dogs",
      createdAt: new Date(Date.UTC(2026, 5, 15 - (idx + 1))).toISOString(),
      variants: [makeVariant(`v_dog_${padded}`, amounts[idx])],
    })
  }),
]

const catProducts = Array.from({ length: 4 }, (_, idx) => {
  const num = idx + 1
  const padded = String(num).padStart(2, "0")
  return makeProduct({
    id: `prod_cat_${padded}`,
    title: `Cat ${padded}`,
    handle: `cat-${padded}`,
    categoryId: "pcat_cats",
    createdAt: new Date(Date.UTC(2026, 6, 10 - idx)).toISOString(),
    variants: [makeVariant(`v_cat_${padded}`, num * 100_000)],
  })
})

const allProducts = [...dogProducts, ...catProducts]

function isVariantPurchasable(variant) {
  if (!variant?.id) return false
  const inStock =
    !variant.manage_inventory ||
    Boolean(variant.allow_backorder) ||
    (variant.inventory_quantity ?? 0) > 0
  if (!inStock) return false
  const amt = variant.calculated_price?.calculated_amount
  return typeof amt === "number" && Number.isFinite(amt) && amt > 0
}

function getLowestPurchasablePrice(product) {
  let lowest = null
  for (const variant of product.variants ?? []) {
    if (!isVariantPurchasable(variant)) continue
    const amt = variant.calculated_price.calculated_amount
    if (lowest === null || amt < lowest) lowest = amt
  }
  return lowest
}

function compareIds(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function sortProductsForMode(products, order) {
  const copy = [...products]
  if (order === "price_asc" || order === "price_desc") {
    copy.sort((a, b) => {
      const pa = getLowestPurchasablePrice(a)
      const pb = getLowestPurchasablePrice(b)
      if (pa === null && pb === null) return compareIds(a.id, b.id)
      if (pa === null) return 1
      if (pb === null) return -1
      if (pa !== pb) return order === "price_asc" ? pa - pb : pb - pa
      return compareIds(a.id, b.id)
    })
    return copy
  }

  copy.sort((a, b) => {
    const ta = new Date(a.created_at).getTime()
    const tb = new Date(b.created_at).getTime()
    if (ta !== tb) return tb - ta
    return compareIds(a.id, b.id)
  })
  return copy
}

const requestControl = {
  failOffset12: false,
  holdRule: null, // { match: (params) => boolean, onHit: () => void, releasePromise: Promise<void> }
  productRequests: [],
}

async function fixture(req, res) {
  const { pathname, searchParams } = new URL(req.url, "http://fixture")
  const reply = (data, status = 200) =>
    res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(data))

  if (pathname === "/store/regions") {
    return reply({ regions: [region], count: 1 })
  }
  if (pathname === "/store/product-categories") {
    const handle = searchParams.get("handle")
    if (handle) {
      const match = allCategories.find((item) => item.handle === handle)
      return reply({ product_categories: match ? [match] : [], count: match ? 1 : 0 })
    }
    return reply({ product_categories: allCategories, count: allCategories.length })
  }
  if (pathname === "/store/products") {
    const order = searchParams.get("order") || "-created_at"
    const offset = Number(searchParams.get("offset") ?? 0)
    const limit = Number(searchParams.get("limit") ?? 12)
    const categoryIds = [
      ...searchParams.getAll("category_id[]"),
      ...searchParams.getAll("category_id"),
    ].filter(Boolean)

    requestControl.productRequests.push({
      order: searchParams.get("order"),
      offset,
      limit,
      categoryIds,
    })

    if (requestControl.holdRule && requestControl.holdRule.match({ order, offset, limit, categoryIds })) {
      const rule = requestControl.holdRule
      requestControl.holdRule = null
      rule.onHit()
      await rule.releasePromise
    }

    if (requestControl.failOffset12 && offset === 12) {
      return reply({ message: "Simulated next-page failure" }, 500)
    }

    const filtered = categoryIds.length
      ? allProducts.filter((p) => categoryIds.includes(p.category_id))
      : allProducts
    const sorted = sortProductsForMode(filtered, order)
    return reply({
      products: sorted.slice(offset, offset + limit),
      count: sorted.length,
      offset,
      limit,
    })
  }
  if (pathname === "/store/customers/me") {
    return reply({ message: "Unauthorized" }, 401)
  }
  if (pathname.startsWith("/api/")) {
    return reply({ data: null }, 404)
  }
  return reply({ message: `Fixture has no route for ${req.method} ${pathname}` }, 404)
}

const upstream = createServer((req, res) => {
  fixture(req, res).catch((error) => {
    console.error(error)
    res.writeHead(500).end()
  })
})
const upstreamOrigin = `http://127.0.0.1:${await listen(upstream)}`
const probe = createServer()
const port = await listen(probe)
await new Promise((resolve) => probe.close(resolve))
const origin = `http://127.0.0.1:${port}`

const { processHandle: storefront, stop: stopStorefront } = startFixtureStorefront(port, {
  ...process.env,
  MEDUSA_INTERNAL_URL: upstreamOrigin,
  STRAPI_INTERNAL_URL: upstreamOrigin,
  STRAPI_API_TOKEN: "",
  NEXT_PUBLIC_BASE_URL: origin,
  NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "pk_fixture",
})

let serverLog = ""
for (const stream of [storefront.stdout, storefront.stderr]) {
  stream.on("data", (chunk) => { serverLog = (serverLog + chunk).slice(-20_000) })
}

function createGate() {
  let resolveHit
  let release
  const hitPromise = new Promise((resolve) => { resolveHit = resolve })
  const releasePromise = new Promise((resolve) => { release = resolve })
  return {
    hitPromise,
    release,
    onHit: () => resolveHit(),
    releasePromise,
  }
}

async function readVisibleCards(page) {
  return page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('[role="list"].no-scrollbar [role="listitem"]'))
    const entries = []
    for (const row of rows) {
      const pos = Number(row.getAttribute("aria-posinset"))
      const cards = Array.from(row.querySelectorAll("[data-product-id]"))
      cards.forEach((card, cardIdx) => {
        entries.push({
          id: card.getAttribute("data-product-id"),
          rowPos: pos,
          colIdx: cardIdx,
        })
      })
    }
    return entries
  })
}

async function collectAllVirtualCards(page) {
  const grid = page.locator('[role="list"].no-scrollbar')
  await grid.waitFor({ state: "visible" })
  const seen = new Map()

  const captureCurrent = async () => {
    const visible = await readVisibleCards(page)
    for (const item of visible) {
      const existing = seen.get(item.id)
      if (existing) {
        assert.deepEqual(existing, item, `Card ${item.id} moved position during scroll`)
      } else {
        seen.set(item.id, item)
      }
    }
  }

  await grid.evaluate((el) => { el.scrollTop = 0 })
  await delay(80)
  await captureCurrent()

  const maxScroll = await grid.evaluate((el) => Math.max(0, el.scrollHeight - el.clientHeight))
  for (const frac of [0.35, 0.7, 1]) {
    await grid.evaluate((el, top) => { el.scrollTop = top }, Math.round(maxScroll * frac))
    await delay(100)
    await captureCurrent()
  }

  await grid.evaluate((el) => { el.scrollTop = 0 })
  await delay(80)

  return Array.from(seen.values()).sort((a, b) =>
    a.rowPos !== b.rowPos ? a.rowPos - b.rowPos : a.colIdx - b.colIdx,
  )
}

async function verifyModeAppend(context, { label, path, orderMode }) {
  const page = await context.newPage()
  await page.setViewportSize({ width: 1440, height: 900 })
  try {
    // Hold offset=12 until we capture page 1 cards and positions before fetching page 2.
    const gate = createGate()
    requestControl.holdRule = {
      match: ({ offset }) => offset === 12,
      onHit: gate.onHit,
      releasePromise: gate.releasePromise,
    }
    requestControl.productRequests = []

    await page.goto(`${origin}${path}`, { waitUntil: "domcontentloaded" })
    await page.locator('[role="list"].no-scrollbar [data-product-id]').first().waitFor({ state: "visible" })
    await delay(150)

    const expectedGlobal = sortProductsForMode(dogProducts, orderMode).map((p) => p.id)

    const beforePage2 = await readVisibleCards(page)
    assert.equal(beforePage2.length, 12, `${label}: expected 12 cards on page 1 before page 2 loads`)
    assert.deepEqual(
      beforePage2.map((c) => c.id),
      expectedGlobal.slice(0, 12),
      `${label}: page 1 order mismatch`,
    )

    // Release page 2 and scroll to ensure page 2 renders.
    gate.release()
    const grid = page.locator('[role="list"].no-scrollbar')
    await grid.evaluate((el) => { el.scrollTop = el.scrollHeight })
    await page.locator(`[data-product-id="${expectedGlobal[17]}"]`).waitFor({ state: "attached" })

    // Scroll back to top and assert page 1 cards kept exact order and positions.
    await grid.evaluate((el) => { el.scrollTop = 0 })
    await page.locator(`[data-product-id="${expectedGlobal[0]}"]`).waitFor({ state: "visible" })
    const page1After = await readVisibleCards(page)
    assert.deepEqual(
      page1After.slice(0, 12),
      beforePage2,
      `${label}: existing page 1 cards shifted or reordered after page 2 appended`,
    )

    // Collect all cards across all virtualized rows -> must match all 18 in global order, 0 duplicates.
    const allCards = await collectAllVirtualCards(page)
    assert.equal(allCards.length, 18, `${label}: expected 18 total unique cards`)
    assert.deepEqual(
      allCards.map((c) => c.id),
      expectedGlobal,
      `${label}: full appended global order mismatch`,
    )

    if (orderMode === "-created_at") {
      // Verify default mode without sortBy sent -created_at to backend.
      assert.ok(
        requestControl.productRequests.some((r) => r.order === "-created_at"),
        "Expected default category view without sortBy to request order=-created_at",
      )
    }

    if (orderMode === "price_asc" || orderMode === "price_desc") {
      // Both unpriced/all-OOS products must be at the very end (indices 16 and 17).
      assert.deepEqual(
        allCards.slice(16).map((c) => c.id),
        ["prod_dog_06", "prod_dog_07"],
        `${label}: expected unpriced/unavailable products last`,
      )
    }
  } finally {
    requestControl.holdRule = null
    await page.close()
  }
}

async function verifyResetOnCategoryAndSortChange(context) {
  const page = await context.newPage()
  await page.setViewportSize({ width: 1440, height: 900 })
  try {
    await page.goto(`${origin}/categories/dogs`, { waitUntil: "networkidle" })
    const grid = page.locator('[role="list"].no-scrollbar')
    await grid.evaluate((el) => { el.scrollTop = el.scrollHeight })
    await page.locator('[data-product-id="prod_dog_18"]').waitFor({ state: "attached" })

    // Switch sort to price_asc -> hold offset=12 to prove pagination reset to page 1.
    const sortGate = createGate()
    requestControl.holdRule = {
      match: ({ order, offset }) => order === "price_asc" && offset === 12,
      onHit: sortGate.onHit,
      releasePromise: sortGate.releasePromise,
    }
    requestControl.productRequests = []

    const priceAscRadio = page.locator('aside input[name="category-sort"][value="price_asc"]')
    await priceAscRadio.evaluate((input) => input.click())
    await page.waitForURL((url) => url.pathname === "/categories/dogs" && url.searchParams.get("sortBy") === "price_asc")
    await delay(150)

    const priceAscPage1 = await readVisibleCards(page)
    assert.equal(priceAscPage1.length, 12, "Changing sort should reset pagination to page 1 (12 items)")
    assert.ok(
      requestControl.productRequests.some((r) => r.order === "price_asc" && r.offset === 0),
      "Expected offset=0 request after sort change",
    )
    sortGate.release()
    await page.locator('[role="list"].no-scrollbar').evaluate((el) => { el.scrollTop = el.scrollHeight })
    await page.locator('[data-product-id="prod_dog_07"]').waitFor({ state: "attached" })

    // Switch category to cats -> pagination resets and shows only cat products.
    await page.locator("aside").first().getByRole("link", { name: "گربه", exact: true }).click()
    await page.waitForURL((url) => url.pathname === "/categories/cats")
    await page.locator('[data-product-id="prod_cat_01"]').waitFor({ state: "visible" })
    const catCards = await collectAllVirtualCards(page)
    assert.equal(catCards.length, 4)
    assert.ok(catCards.every((c) => c.id.startsWith("prod_cat_")))
  } finally {
    requestControl.holdRule = null
    await page.close()
  }
}

async function verifyLateResponseIgnored(context) {
  const page = await context.newPage()
  await page.setViewportSize({ width: 1440, height: 900 })
  try {
    // Hold page 2 of price_asc so it stays in-flight while user switches to price_desc.
    const lateGate = createGate()
    requestControl.holdRule = {
      match: ({ order, offset }) => order === "price_asc" && offset === 12,
      onHit: lateGate.onHit,
      releasePromise: lateGate.releasePromise,
    }

    await page.goto(`${origin}/categories/dogs?sortBy=price_asc`, { waitUntil: "domcontentloaded" })
    await lateGate.hitPromise

    // Also hold price_desc page 2 briefly so only price_desc page 1 is expected in DOM.
    const descPage2Gate = createGate()
    requestControl.holdRule = {
      match: ({ order, offset }) => order === "price_desc" && offset === 12,
      onHit: descPage2Gate.onHit,
      releasePromise: descPage2Gate.releasePromise,
    }

    const priceDescRadio = page.locator('aside input[name="category-sort"][value="price_desc"]')
    await priceDescRadio.evaluate((input) => input.click())
    await page.waitForURL((url) => url.pathname === "/categories/dogs" && url.searchParams.get("sortBy") === "price_desc")

    const expectedDescPage1 = sortProductsForMode(dogProducts, "price_desc")
      .slice(0, 12)
      .map((p) => p.id)
    await page.locator(`[data-product-id="${expectedDescPage1[0]}"]`).waitFor({ state: "visible" })

    // Release the stale price_asc page 2 response and verify it does NOT enter price_desc.
    lateGate.release()
    await delay(300)

    const cardsAfterLate = await readVisibleCards(page)
    assert.deepEqual(
      cardsAfterLate.map((c) => c.id),
      expectedDescPage1,
      "Late page response from previous query must not enter active query list",
    )
    assert.equal(cardsAfterLate.some((c) => c.id === "prod_dog_06" || c.id === "prod_dog_07"), false)

    descPage2Gate.release()
  } finally {
    requestControl.holdRule = null
    await page.close()
  }
}

async function verifyNextPageErrorAndRetry(context) {
  const page = await context.newPage()
  await page.setViewportSize({ width: 1440, height: 900 })
  try {
    const page2Gate = createGate()
    requestControl.failOffset12 = true
    requestControl.holdRule = {
      match: ({ offset }) => offset === 12,
      onHit: page2Gate.onHit,
      releasePromise: page2Gate.releasePromise,
    }

    await page.goto(`${origin}/categories/dogs?sortBy=price_asc`, { waitUntil: "domcontentloaded" })
    await page.locator('[role="list"].no-scrollbar [data-product-id]').first().waitFor({ state: "visible" })

    const beforeError = await readVisibleCards(page)
    assert.equal(beforeError.length, 12)

    page2Gate.release()
    const errorBanner = page.getByTestId("category-next-page-error")
    await errorBanner.waitFor({ state: "visible" })
    const retryButton = page.getByTestId("category-next-page-retry")
    assert.equal(await retryButton.innerText(), strings.category.grid.retry)

    // Loaded page 1 cards must remain visible in their exact positions on failure.
    const duringError = await readVisibleCards(page)
    assert.deepEqual(duringError, beforeError, "Loaded cards shifted or disappeared on next-page error")

    // Allow retry to succeed and click Retry.
    requestControl.failOffset12 = false
    await retryButton.click()
    await errorBanner.waitFor({ state: "hidden" })

    const expectedAsc = sortProductsForMode(dogProducts, "price_asc").map((p) => p.id)
    const grid = page.locator('[role="list"].no-scrollbar')
    await grid.evaluate((el) => { el.scrollTop = el.scrollHeight })
    await page.locator(`[data-product-id="${expectedAsc[17]}"]`).waitFor({ state: "attached" })

    const allCards = await collectAllVirtualCards(page)
    assert.equal(allCards.length, 18)
    assert.deepEqual(allCards.map((c) => c.id), expectedAsc)
    assert.deepEqual(allCards.slice(0, 12), beforeError)
  } finally {
    requestControl.failOffset12 = false
    requestControl.holdRule = null
    await page.close()
  }
}

let browser
try {
  for (let attempt = 0; ; attempt++) {
    if (attempt === 60 || storefront.exitCode !== null) throw new Error("Fixture storefront failed to start")
    try {
      if ((await fetch(`${origin}/robots.txt`, { signal: AbortSignal.timeout(2000) })).ok) break
    } catch {}
    await delay(500)
  }

  browser = await chromium.launch({ channel: "chrome" })
  const context = await browser.newContext()
  await context.route((url) => url.origin !== origin, (route) => route.abort())

  await verifyModeAppend(context, {
    label: "default newest-first (no sortBy)",
    path: "/categories/dogs",
    orderMode: "-created_at",
  })
  console.log("PASS default newest-first (no sortBy) appends page 2 cleanly without moving existing cards")

  await verifyModeAppend(context, {
    label: "price_asc",
    path: "/categories/dogs?sortBy=price_asc",
    orderMode: "price_asc",
  })
  console.log("PASS price_asc appends page 2 cleanly with cheaper OOS ignored and unpriced/OOS last")

  await verifyModeAppend(context, {
    label: "price_desc",
    path: "/categories/dogs?sortBy=price_desc",
    orderMode: "price_desc",
  })
  console.log("PASS price_desc appends page 2 cleanly with unpriced/OOS still last")

  await verifyResetOnCategoryAndSortChange(context)
  console.log("PASS category and sort changes reset pagination to page 1")

  await verifyLateResponseIgnored(context)
  console.log("PASS late response from previous query is ignored")

  await verifyNextPageErrorAndRetry(context)
  console.log("PASS next-page error preserves loaded cards and retry appends failed page once")

  await context.close()
} catch (error) {
  console.error(serverLog)
  throw error
} finally {
  await browser?.close()
  await stopStorefront()
  upstream.close()
  upstream.closeAllConnections()
}
