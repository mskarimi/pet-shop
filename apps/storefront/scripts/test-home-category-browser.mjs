// Run from the storefront with PLAYWRIGHT_MODULE pointing to a local Playwright installation.
import assert from "node:assert/strict"
import { once } from "node:events"
import { mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { startFixtureStorefront } from "./browser-fixture-storefront.mjs"

const require = createRequire(import.meta.url)
const playwright = require(process.env.PLAYWRIGHT_MODULE || "playwright")
const strings = require("../src/lib/i18n/locales/fa/common.json")

const browserName = process.env.BROWSER || "chrome"
const storefrontMode = process.env.STOREFRONT_MODE || "dev"
// Symmetric tolerance for Back/Forward scroll restoration across engines
// (accounts for sub-pixel rounding and scrollbar/font metrics without masking drift).
const BACK_FORWARD_TOLERANCE_PX = 16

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

const dryDogFood = {
  id: "pcat_dry_dog_food",
  name: "غذای خشک سگ",
  handle: "dry-dog-food",
  rank: 0,
  parent_category_id: "pcat_dog_food",
  parent_category: { id: "pcat_dog_food", name: "غذای سگ", handle: "dog-food" },
  category_children: [],
  products: [],
}

const dogFood = {
  id: "pcat_dog_food",
  name: "غذای سگ",
  handle: "dog-food",
  rank: 0,
  parent_category_id: "pcat_dogs",
  parent_category: { id: "pcat_dogs", name: "سگ", handle: "dogs" },
  category_children: [dryDogFood],
  products: [],
}

const dogToys = {
  id: "pcat_dog_toys",
  name: "اسباب‌بازی سگ",
  handle: "dog-toys",
  rank: 1,
  parent_category_id: "pcat_dogs",
  parent_category: { id: "pcat_dogs", name: "سگ", handle: "dogs" },
  category_children: [],
  products: [],
}

const dogs = {
  id: "pcat_dogs",
  name: "سگ",
  handle: "dogs",
  rank: 0,
  parent_category_id: null,
  parent_category: null,
  category_children: [dogFood, dogToys],
  products: [],
}

const catFood = {
  id: "pcat_cat_food",
  name: "غذای گربه",
  handle: "cat-food",
  rank: 0,
  parent_category_id: "pcat_cats",
  parent_category: { id: "pcat_cats", name: "گربه", handle: "cats" },
  category_children: [],
  products: [],
}

const cats = {
  id: "pcat_cats",
  name: "گربه",
  handle: "cats",
  rank: 1,
  parent_category_id: null,
  parent_category: null,
  category_children: [catFood],
  products: [],
}

const allCategories = [dogs, dogFood, dryDogFood, dogToys, cats, catFood]

const fixtureProducts = Array.from({ length: 24 }, (_, index) => {
  const number = index + 1
  const amount = number * 100_000
  return {
    id: `prod_category_fixture_${number}`,
    title: `Fixture product ${number}`,
    handle: `category-fixture-${number}`,
    description: `Fixture description for product ${number}.`,
    created_at: new Date(Date.UTC(2026, 0, number)).toISOString(),
    categories: [dryDogFood],
    images: [],
    options: [],
    variants: [
      {
        id: `var_category_fixture_${number}`,
        title: "Default",
        manage_inventory: false,
        allow_backorder: false,
        inventory_quantity: 10,
        calculated_price: {
          calculated_amount: amount,
          original_amount: amount,
          currency_code: "irr",
          calculated_price: { price_list_type: "default" },
        },
      },
    ],
  }
})

let productsResponseDelayMs = 0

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
    if (productsResponseDelayMs > 0) {
      await delay(productsResponseDelayMs)
    }
    const handle = searchParams.get("handle")
    if (handle) {
      const match = fixtureProducts.find((item) => item.handle === handle)
      return reply({
        products: match ? [match] : [],
        count: match ? 1 : 0,
        offset: 0,
        limit: 1,
      })
    }
    const order = searchParams.get("order")
    const offset = Number(searchParams.get("offset") ?? 0)
    const limit = Number(searchParams.get("limit") ?? 12)
    if (order === "created_at" || order === "-created_at") {
      const ordered =
        order === "-created_at" ? [...fixtureProducts].reverse() : fixtureProducts
      const pageItems = ordered.slice(offset, offset + limit)
      const responseProducts =
        limit === 8 ? pageItems.map((item) => ({ ...item, variants: [] })) : pageItems
      return reply({
        products: responseProducts,
        count: ordered.length,
        offset,
        limit,
      })
    }
    // Price-sorted or general listing queries fetch all matching products and sort client/server-side.
    return reply({
      products: fixtureProducts.slice(offset, offset + limit),
      count: fixtureProducts.length,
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

async function assertRtlNoOverflow(page, label) {
  const layout = await page.evaluate(() => ({
    dir: document.documentElement.dir || getComputedStyle(document.documentElement).direction,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
  }))
  assert.deepEqual(layout, { dir: "rtl", overflow: false }, `Expected RTL and no horizontal overflow at ${label}`)
}

async function assertFaqIconState(trigger, expectedOpen, label) {
  const state = await trigger.evaluate((button) => {
    const svgs = Array.from(button.querySelectorAll("span[aria-hidden='true'] svg"))
    return {
      dataState: button.getAttribute("data-state"),
      ariaExpanded: button.getAttribute("aria-expanded"),
      svgCount: svgs.length,
      plusDisplay: svgs[0] ? getComputedStyle(svgs[0]).display : null,
      plusWidth: svgs[0] ? svgs[0].getBoundingClientRect().width : 0,
      xmarkDisplay: svgs[1] ? getComputedStyle(svgs[1]).display : null,
      xmarkWidth: svgs[1] ? svgs[1].getBoundingClientRect().width : 0,
    }
  })

  assert.equal(state.svgCount, 2, `Expected Plus and XMark Medusa icons in ${label}`)
  if (expectedOpen) {
    assert.equal(state.dataState, "open", `Expected open data-state in ${label}`)
    assert.equal(state.ariaExpanded, "true", `Expected aria-expanded=true in ${label}`)
    assert.equal(state.plusDisplay, "none", `Expected Plus icon hidden when open in ${label}`)
    assert.equal(state.xmarkDisplay, "block", `Expected XMark icon visible when open in ${label}`)
    assert.ok(state.xmarkWidth > 0, `Expected non-zero XMark width in ${label}`)
  } else {
    assert.equal(state.dataState, "closed", `Expected closed data-state in ${label}`)
    assert.equal(state.ariaExpanded, "false", `Expected aria-expanded=false in ${label}`)
    assert.notEqual(state.plusDisplay, "none", `Expected Plus icon visible when closed in ${label}`)
    assert.ok(state.plusWidth > 0, `Expected non-zero Plus width in ${label}`)
    assert.equal(state.xmarkDisplay, "none", `Expected XMark icon hidden when closed in ${label}`)
  }
}

async function verifyHomepage(context, viewport) {
  const page = await context.newPage()
  await page.setViewportSize(viewport)
  try {
    await page.goto(`${origin}/`, { waitUntil: "networkidle" })
    const faqSection = page.locator('section[aria-labelledby="home-faq-title"]')
    await faqSection.waitFor({ state: "visible" })

    await assertRtlNoOverflow(page, `home ${viewport.width}x${viewport.height}`)
    assert.equal(await page.getByText("خریدتان را ادامه دهید").count(), 0)
    const bodyText = await page.locator("body").innerText()
    assert.equal(bodyText.includes("خریدتان را ادامه دهید"), false)

    const triggers = faqSection.locator("button[aria-expanded]")
    assert.equal(await triggers.count(), 4)

    await assertFaqIconState(triggers.nth(0), true, "initial item 0")
    await assertFaqIconState(triggers.nth(1), false, "initial item 1")

    // Pointer toggle swaps Plus <-> XMark
    await triggers.nth(1).click()
    await assertFaqIconState(triggers.nth(1), true, "clicked item 1 open")
    await assertFaqIconState(triggers.nth(0), false, "item 0 auto-collapsed")
    await triggers.nth(1).click()
    await assertFaqIconState(triggers.nth(1), false, "clicked item 1 closed")

    // Keyboard operability: Enter, ArrowDown, Space
    await triggers.nth(0).focus()
    await page.keyboard.press("Enter")
    await assertFaqIconState(triggers.nth(0), true, "keyboard Enter item 0 open")
    await page.keyboard.press("ArrowDown")
    const focusedText = await page.evaluate(() => document.activeElement?.textContent ?? "")
    assert.ok(focusedText.includes(await triggers.nth(1).innerText()), "ArrowDown should move focus to item 1")
    await page.keyboard.press("Space")
    await assertFaqIconState(triggers.nth(1), true, "keyboard Space item 1 open")
    await assertFaqIconState(triggers.nth(0), false, "keyboard item 0 collapsed")
    await page.keyboard.press("Space")
    await assertFaqIconState(triggers.nth(1), false, "keyboard Space item 1 closed")
  } finally {
    await page.close()
  }
}

async function assertSidebarTree(navLocator, label) {
  const linkInfo = await navLocator.evaluate((nav) => {
    const links = Array.from(nav.querySelectorAll("a"))
    return {
      countLabelNodes: nav.querySelectorAll('[aria-label*="زیردسته"]').length,
      nestedListsBorderCount: nav.querySelectorAll("ul ul.border-r").length,
      links: links.map((a) => ({
        text: a.textContent?.trim() ?? "",
        href: a.getAttribute("href"),
        ariaCurrent: a.getAttribute("aria-current"),
        className: a.className,
        paddingRight: parseFloat(getComputedStyle(a).paddingRight),
        rectRight: a.getBoundingClientRect().right,
      })),
    }
  })

  assert.equal(linkInfo.countLabelNodes, 0, `Expected no child count aria-labels in ${label}`)
  assert.ok(linkInfo.nestedListsBorderCount >= 2, `Expected nested RTL bordered lists in ${label}`)

  const expectedLinks = [
    [strings.common.allCategories, "/categories"],
    ["سگ", "/categories/dogs"],
    ["غذای سگ", "/categories/dogs?category=dog-food"],
    ["غذای خشک سگ", "/categories/dogs?category=dry-dog-food"],
    ["اسباب‌بازی سگ", "/categories/dogs?category=dog-toys"],
    ["گربه", "/categories/cats"],
    ["غذای گربه", "/categories/cats?category=cat-food"],
  ]
  assert.deepEqual(
    linkInfo.links.map(({ text, href }) => [text, href]),
    expectedLinks,
    `Expected exact category names (no subcategory counts) and nested hrefs in ${label}`,
  )
  for (const { text } of linkInfo.links) {
    assert.doesNotMatch(text, /[0-9۰-۹]/, `Unexpected count digit in category link "${text}" (${label})`)
  }

  const byText = new Map(linkInfo.links.map((entry) => [entry.text, entry]))
  const root = byText.get("سگ")
  const child = byText.get("غذای سگ")
  const grandchild = byText.get("غذای خشک سگ")
  assert.ok(root.paddingRight < child.paddingRight && child.paddingRight < grandchild.paddingRight,
    `Expected progressive RTL paddingRight indentation in ${label}: ${root.paddingRight} < ${child.paddingRight} < ${grandchild.paddingRight}`)
  assert.ok(root.rectRight > child.rectRight && child.rectRight > grandchild.rectRight,
    `Expected nested RTL links to indent inward from the right edge in ${label}: ${root.rectRight} > ${child.rectRight} > ${grandchild.rectRight}`)

  return byText
}

async function verifyDesktopCategorySidebar(context) {
  const viewport = { width: 1280, height: 900 }
  const page = await context.newPage()
  await page.setViewportSize(viewport)
  try {
    await page.goto(`${origin}/categories`, { waitUntil: "networkidle" })
    const aside = page.locator("aside").first()
    await aside.waitFor({ state: "visible" })
    assert.equal(await page.getByRole("button", { name: strings.category.sidebar.mobileTrigger }).isVisible(), false)
    await assertRtlNoOverflow(page, "categories desktop 1280x900")

    const nav = aside.getByRole("navigation", { name: strings.category.sidebar.ariaLabel })
    let map = await assertSidebarTree(nav, "desktop /categories")
    assert.equal(map.get(strings.common.allCategories).ariaCurrent, "page")
    assert.ok(map.get(strings.common.allCategories).className.includes("bg-slate-950"))

    // Navigate to root category
    await nav.getByRole("link", { name: "سگ", exact: true }).click()
    await page.waitForURL((url) => url.pathname === "/categories/dogs" && !url.searchParams.has("category"))
    map = await assertSidebarTree(nav, "desktop /categories/dogs")
    assert.equal(map.get("سگ").ariaCurrent, "page")
    assert.ok(map.get("سگ").className.includes("bg-slate-950"))

    // Navigate to nested grandchild category
    await nav.getByRole("link", { name: "غذای خشک سگ", exact: true }).click()
    await page.waitForURL((url) => url.pathname === "/categories/dogs" && url.searchParams.get("category") === "dry-dog-food")
    map = await assertSidebarTree(nav, "desktop /categories/dogs?category=dry-dog-food")
    assert.equal(map.get("غذای خشک سگ").ariaCurrent, "page")
    assert.ok(map.get("غذای خشک سگ").className.includes("bg-slate-950"))
    assert.equal(map.get("سگ").ariaCurrent, null)
    assert.ok(map.get("سگ").className.includes("bg-slate-50"))
    assert.equal(map.get("غذای سگ").ariaCurrent, null)
    assert.ok(map.get("غذای سگ").className.includes("bg-slate-50"))
  } finally {
    await page.close()
  }
}

async function verifyMobileCategorySidebar(context) {
  const viewport = { width: 390, height: 844 }
  const page = await context.newPage()
  await page.setViewportSize(viewport)
  try {
    await page.goto(`${origin}/categories/dogs?category=dry-dog-food`, { waitUntil: "networkidle" })
    assert.equal(await page.locator("aside").first().isVisible(), false)
    const trigger = page.getByRole("button", { name: strings.category.sidebar.mobileTrigger })
    await trigger.waitFor({ state: "visible" })
    await assertRtlNoOverflow(page, "categories mobile 390x844")

    await trigger.click()
    const dialog = page.getByRole("dialog")
    await dialog.waitFor({ state: "visible" })
    assert.equal(await dialog.getAttribute("dir"), "rtl")

    const nav = dialog.getByRole("navigation", { name: strings.category.sidebar.ariaLabel })
    let map = await assertSidebarTree(nav, "mobile BottomSheet dry-dog-food")
    assert.equal(map.get("غذای خشک سگ").ariaCurrent, "page")
    assert.ok(map.get("غذای خشک سگ").className.includes("bg-slate-950"))
    assert.ok(map.get("غذای سگ").className.includes("bg-slate-50"))
    assert.ok(map.get("سگ").className.includes("bg-slate-50"))

    // Click nested child link inside BottomSheet -> closes sheet and updates active state
    await nav.getByRole("link", { name: "غذای سگ", exact: true }).click()
    await dialog.waitFor({ state: "hidden" })
    await page.waitForURL((url) => url.pathname === "/categories/dogs" && url.searchParams.get("category") === "dog-food")

    await trigger.click()
    await dialog.waitFor({ state: "visible" })
    map = await assertSidebarTree(nav, "mobile BottomSheet dog-food")
    assert.equal(map.get("غذای سگ").ariaCurrent, "page")
    assert.ok(map.get("غذای سگ").className.includes("bg-slate-950"))
    assert.equal(map.get("غذای خشک سگ").ariaCurrent, null)
    assert.ok(map.get("سگ").className.includes("bg-slate-50"))
  } finally {
    await page.close()
  }
}

async function verifyNewestProductsAppend(context) {
  const page = await context.newPage()
  await page.setViewportSize({ width: 1440, height: 900 })
  try {
    await page.goto(`${origin}/categories`, { waitUntil: "networkidle" })
    const first = page.getByRole("link", { name: "Fixture product 24", exact: true })
    await first.waitFor({ state: "visible" })
    const grid = page.locator('[role="list"].no-scrollbar')
    const firstRow = await first.evaluate((link) => link.closest("[role=listitem]").getAttribute("aria-posinset"))
    assert.equal(firstRow, "1")

    await grid.evaluate((element) => { element.scrollTop = element.scrollHeight })
    await page.getByRole("link", { name: "Fixture product 12", exact: true }).waitFor({ state: "attached" })
    await grid.evaluate((element) => { element.scrollTop = 0 })
    await first.waitFor({ state: "visible" })
    assert.equal(await first.evaluate((link) => link.closest("[role=listitem]").getAttribute("aria-posinset")), firstRow)
  } finally {
    await page.close()
  }
}

async function waitForSettledScroll(page, extraMs = 500) {
  await page.waitForLoadState("networkidle")
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
  if (extraMs > 0) {
    await delay(extraMs)
  }
}

async function readScrollMetrics(page) {
  return page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0]
    const grid = document.querySelector('[role="list"].no-scrollbar')
    return {
      scrollY: Math.round(window.scrollY),
      maxScrollY: Math.max(
        0,
        Math.round(document.documentElement.scrollHeight - window.innerHeight),
      ),
      gridScrollTop: grid ? Math.round(grid.scrollTop) : null,
      gridMaxScrollTop: grid
        ? Math.max(0, Math.round(grid.scrollHeight - grid.clientHeight))
        : null,
      scrollRestoration: history.scrollRestoration,
      navType: nav ? nav.type : null,
      url: window.location.pathname + window.location.search + window.location.hash,
    }
  })
}

async function scrollDocumentTo(page, ratio) {
  return page.evaluate((targetRatio) => {
    const maxY = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight,
    )
    const targetY = Math.round(maxY * targetRatio)
    window.scrollTo({ top: targetY, left: 0, behavior: "instant" })
    return Math.round(window.scrollY)
  }, ratio)
}

async function hardReload(page) {
  if (browserName === "chrome" || browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page)
    try {
      const loadPromise = page.waitForEvent("load")
      await cdp.send("Page.reload", { ignoreCache: true })
      await loadPromise
    } finally {
      await cdp.detach()
    }
    return
  }
  await page.reload({ waitUntil: "load" })
}

async function verifyHomepageReloadScroll(context, viewport) {
  const label = `/ ${viewport.width}x${viewport.height}`
  const page = await context.newPage()
  await page.setViewportSize(viewport)
  try {
    await page.goto(`${origin}/`, { waitUntil: "networkidle" })
    await waitForSettledScroll(page, 200)
    await assertRtlNoOverflow(page, `reload-fresh ${label}`)

    const fresh = await readScrollMetrics(page)
    assert.equal(fresh.scrollY, 0, `Fresh visit should start at scrollY=0 (${label})`)
    assert.equal(fresh.scrollRestoration, "auto", `Fresh visit should keep scrollRestoration=auto (${label})`)
    assert.ok(fresh.maxScrollY > 400, `Expected scrollable homepage (${label}), got maxScrollY=${fresh.maxScrollY}`)

    // Middle position -> normal reload
    const midBefore = await scrollDocumentTo(page, 0.5)
    assert.ok(midBefore > 200, `Expected mid scroll > 200 (${label}), got ${midBefore}`)
    await page.reload({ waitUntil: "load" })
    await waitForSettledScroll(page, 500)
    const midAfter = await readScrollMetrics(page)
    assert.equal(midAfter.navType, "reload", `Expected reload navType (${label})`)
    assert.equal(midAfter.scrollY, 0, `Middle reload should reset to scrollY=0 (${label}), got ${midAfter.scrollY}`)
    assert.equal(midAfter.scrollRestoration, "auto", `scrollRestoration should restore to auto after reload (${label})`)
    await assertRtlNoOverflow(page, `reload-mid ${label}`)

    // End position -> normal reload
    const endBefore = await scrollDocumentTo(page, 1)
    assert.ok(endBefore > midBefore, `Expected end scroll > mid scroll (${label})`)
    await page.reload({ waitUntil: "load" })
    await waitForSettledScroll(page, 500)
    const endAfter = await readScrollMetrics(page)
    assert.equal(endAfter.scrollY, 0, `End reload should reset to scrollY=0 (${label}), got ${endAfter.scrollY}`)
    assert.equal(endAfter.scrollRestoration, "auto", `scrollRestoration should restore to auto after end reload (${label})`)

    // Verify top header / hero is visible at top of viewport
    const topVisible = await page.evaluate(() => {
      const header = document.querySelector("header")
      return Boolean(header && header.getBoundingClientRect().top >= -1 && header.getBoundingClientRect().bottom > 0)
    })
    assert.equal(topVisible, true, `Expected top header visible after reload (${label})`)

    // End position -> hard reload (ignoreCache)
    const hardBefore = await scrollDocumentTo(page, 1)
    assert.ok(hardBefore > 400, `Expected hard reload pre-scroll > 400 (${label})`)
    await hardReload(page)
    await waitForSettledScroll(page, 500)
    const hardAfter = await readScrollMetrics(page)
    assert.equal(hardAfter.scrollY, 0, `Hard reload should reset to scrollY=0 (${label}), got ${hardAfter.scrollY}`)
    assert.equal(hardAfter.scrollRestoration, "auto", `scrollRestoration should restore to auto after hard reload (${label})`)

    // Repeated reload
    const repeatBefore = await scrollDocumentTo(page, 0.75)
    await page.reload({ waitUntil: "load" })
    await waitForSettledScroll(page, 500)
    const repeatAfter = await readScrollMetrics(page)
    assert.equal(repeatAfter.scrollY, 0, `Repeated reload should reset to scrollY=0 (${label}), got ${repeatAfter.scrollY}`)

    // Scroll immediately after reload -> must NOT yank user back to 0
    await scrollDocumentTo(page, 0.8)
    await page.reload({ waitUntil: "load" })
    const immediateScroll = await scrollDocumentTo(page, 0.4)
    assert.ok(immediateScroll > 150, `Expected immediate user scroll > 150 (${label}), got ${immediateScroll}`)
    await delay(600)
    const afterImmediateWait = await readScrollMetrics(page)
    assert.ok(
      Math.abs(afterImmediateWait.scrollY - immediateScroll) <= 5,
      `Immediate post-reload scroll must not be yanked back (${label}): started=${immediateScroll}, after=${afterImmediateWait.scrollY}`,
    )

    // On mobile, verify sticky bottom navigation remains visible at viewport bottom
    if (viewport.width < 768) {
      const bottomNavOk = await page.evaluate(() => {
        const nav = document.querySelector("nav.fixed.bottom-0")
        if (!nav) return false
        const rect = nav.getBoundingClientRect()
        return rect.height > 0 && Math.abs(rect.bottom - window.innerHeight) <= 2
      })
      assert.equal(bottomNavOk, true, `Expected mobile sticky bottom navigation anchored at bottom (${label})`)
    }

    console.log(
      `PASS scroll reload ${label} (mid ${midBefore}->${midAfter.scrollY}, end ${endBefore}->${endAfter.scrollY}, hard ${hardBefore}->${hardAfter.scrollY}, repeat ${repeatBefore}->${repeatAfter.scrollY}, immediate ${immediateScroll}->${afterImmediateWait.scrollY})`,
    )
  } finally {
    await page.close()
  }
}

async function verifyCategoryListingReloadScroll(context, { path, expectedFirstProduct, expectedPageTwoProduct, viewport, delayMs = 0 }) {
  const label = `${path} ${viewport.width}x${viewport.height}${delayMs ? ` delay=${delayMs}ms` : ""}`
  const page = await context.newPage()
  await page.setViewportSize(viewport)
  try {
    await page.goto(`${origin}${path}`, { waitUntil: "networkidle" })
    const firstLink = page.getByRole("link", { name: expectedFirstProduct, exact: true })
    await firstLink.waitFor({ state: "visible" })
    await waitForSettledScroll(page, 200)
    await assertRtlNoOverflow(page, `listing-fresh ${label}`)

    const fresh = await readScrollMetrics(page)
    assert.equal(fresh.scrollY, 0, `Fresh listing should start at scrollY=0 (${label})`)
    assert.equal(fresh.gridScrollTop, 0, `Fresh listing inner grid should start at scrollTop=0 (${label})`)

    // Scroll inner virtualized list down to load page 2
    const grid = page.locator('[role="list"].no-scrollbar')
    await grid.evaluate((el) => { el.scrollTop = el.scrollHeight })
    await page.getByRole("link", { name: expectedPageTwoProduct, exact: true }).waitFor({ state: "attached" })
    // Scroll outer document to end
    const outerBefore = await scrollDocumentTo(page, 1)
    const beforeMetrics = await readScrollMetrics(page)
    assert.ok(beforeMetrics.scrollY > 150, `Expected outer scrollY > 150 before reload (${label}), got ${beforeMetrics.scrollY}`)
    assert.ok(beforeMetrics.gridScrollTop > 100, `Expected inner gridScrollTop > 100 before reload (${label}), got ${beforeMetrics.gridScrollTop}`)

    productsResponseDelayMs = delayMs
    try {
      await page.reload({ waitUntil: "load" })
      await firstLink.waitFor({ state: "visible" })
      await waitForSettledScroll(page, 500)
    } finally {
      productsResponseDelayMs = 0
    }

    const afterMetrics = await readScrollMetrics(page)
    assert.equal(afterMetrics.navType, "reload", `Expected reload navType (${label})`)
    assert.equal(afterMetrics.url, path, `Expected URL parameters preserved on reload (${label})`)
    assert.equal(afterMetrics.scrollY, 0, `Expected outer scrollY=0 after reload (${label}), got ${afterMetrics.scrollY}`)
    assert.equal(afterMetrics.gridScrollTop, 0, `Expected inner gridScrollTop=0 after reload (${label}), got ${afterMetrics.gridScrollTop}`)
    assert.equal(afterMetrics.scrollRestoration, "auto", `Expected scrollRestoration=auto after reload (${label})`)

    const firstRowPos = await firstLink.evaluate((link) =>
      link.closest("[role=listitem]")?.getAttribute("aria-posinset"),
    )
    assert.equal(firstRowPos, "1", `Expected first product in row 1 after reload (${label})`)
    await assertRtlNoOverflow(page, `listing-after-reload ${label}`)

    // Verify infinite-query pagination still works cleanly after reload
    await grid.evaluate((el) => { el.scrollTop = el.scrollHeight })
    await page.getByRole("link", { name: expectedPageTwoProduct, exact: true }).waitFor({ state: "attached" })
    await grid.evaluate((el) => { el.scrollTop = 0 })
    await firstLink.waitFor({ state: "visible" })
    const rowAfterPaginate = await firstLink.evaluate((link) =>
      link.closest("[role=listitem]")?.getAttribute("aria-posinset"),
    )
    assert.equal(rowAfterPaginate, "1", `Expected first row stable after post-reload pagination (${label})`)

    console.log(
      `PASS scroll reload ${label} (outer ${outerBefore}->${afterMetrics.scrollY}, grid ${beforeMetrics.gridScrollTop}->${afterMetrics.gridScrollTop})`,
    )
  } finally {
    productsResponseDelayMs = 0
    await page.close()
  }
}

async function verifyBackForwardAndProductReturn(context, viewport) {
  const label = `back/forward ${viewport.width}x${viewport.height}`
  const page = await context.newPage()
  await page.setViewportSize(viewport)
  try {
    // Part 1: Home -> Categories -> Back -> Forward
    await page.goto(`${origin}/`, { waitUntil: "networkidle" })
    // Reload once first to verify our reload policy properly restored history.scrollRestoration="auto"
    await scrollDocumentTo(page, 0.7)
    await page.reload({ waitUntil: "load" })
    await waitForSettledScroll(page, 300)
    assert.equal((await readScrollMetrics(page)).scrollY, 0, `Pre-check reload reset (${label})`)
    assert.equal((await readScrollMetrics(page)).scrollRestoration, "auto", `Pre-check scrollRestoration=auto (${label})`)

    // Scroll to footer on / so the footer /categories link is in viewport without auto-scrolling back up
    const footerCategoriesLink = page.locator('footer a[href="/categories"]').first()
    await footerCategoriesLink.scrollIntoViewIfNeeded()
    await delay(100)
    const homeScrollBefore = (await readScrollMetrics(page)).scrollY
    assert.ok(homeScrollBefore > 200, `Expected homeScrollBefore > 200 (${label}), got ${homeScrollBefore}`)

    // Normal internal link navigation from Home to Categories
    await footerCategoriesLink.click()
    await page.waitForURL((url) => url.pathname === "/categories")
    const firstListingLink = page.getByRole("link", { name: "Fixture product 24", exact: true })
    await firstListingLink.waitFor({ state: "visible" })
    await waitForSettledScroll(page, 300)

    const listingOnEnter = await readScrollMetrics(page)
    assert.equal(listingOnEnter.scrollY, 0, `Normal internal navigation to /categories should start at 0 (${label})`)

    // Scroll Categories outer page down while keeping a product card link inside the viewport
    const listingScrollBefore = await page.evaluate(() => {
      const grid = document.querySelector('[role="list"].no-scrollbar')
      const gridRect = grid ? grid.getBoundingClientRect() : null
      const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      const targetY = gridRect
        ? Math.min(maxY, Math.max(250, Math.round(gridRect.top + window.scrollY - 120)))
        : Math.round(maxY * 0.5)
      window.scrollTo({ top: targetY, left: 0, behavior: "instant" })
      return Math.round(window.scrollY)
    })
    assert.ok(listingScrollBefore > 150, `Expected listingScrollBefore > 150 (${label}), got ${listingScrollBefore}`)

    // Click a product link that is currently visible in the viewport (avoids Playwright scrolling outer page before click)
    const visibleProductHref = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('[role="list"].no-scrollbar a[href^="/products/"]'))
      const match = links.find((a) => {
        const r = a.getBoundingClientRect()
        return r.width > 0 && r.height > 0 && r.top >= 80 && r.bottom <= window.innerHeight - 80
      })
      return (match ?? links[0])?.getAttribute("href") ?? null
    })
    assert.ok(visibleProductHref, `Expected visible product link on /categories (${label})`)
    await page.locator(`[role="list"].no-scrollbar a[href="${visibleProductHref}"]`).first().click()
    await page.waitForURL((url) => url.pathname === visibleProductHref)
    await waitForSettledScroll(page, 600)

    const productOnEnter = await readScrollMetrics(page)
    assert.equal(productOnEnter.scrollY, 0, `Normal internal navigation to PDP should start at 0 (${label})`)

    await scrollDocumentTo(page, 0.5)
    await delay(100)
    const settledProductScrollBefore = (await readScrollMetrics(page)).scrollY
    assert.ok(settledProductScrollBefore > 100, `Expected productScrollBefore > 100 (${label}), got ${settledProductScrollBefore}`)

    // Browser Back: PDP -> Categories (must restore Categories scroll position within strict tolerance)
    await page.goBack()
    await page.waitForURL((url) => url.pathname === "/categories")
    await firstListingLink.waitFor({ state: "visible" })
    await waitForSettledScroll(page, 400)
    const listingAfterBack = await readScrollMetrics(page)
    assert.ok(
      Math.abs(listingAfterBack.scrollY - listingScrollBefore) <= BACK_FORWARD_TOLERANCE_PX,
      `Back from PDP should restore /categories scroll within ±${BACK_FORWARD_TOLERANCE_PX}px (${label}): before=${listingScrollBefore}, afterBack=${listingAfterBack.scrollY}`,
    )

    // Browser Forward: Categories -> PDP (must restore PDP scroll position within strict tolerance)
    await page.goForward()
    await page.waitForURL((url) => url.pathname === visibleProductHref)
    await waitForSettledScroll(page, 400)
    const productAfterForward = await readScrollMetrics(page)
    assert.ok(
      Math.abs(productAfterForward.scrollY - settledProductScrollBefore) <= BACK_FORWARD_TOLERANCE_PX,
      `Forward to PDP should restore PDP scroll within ±${BACK_FORWARD_TOLERANCE_PX}px (${label}): before=${settledProductScrollBefore}, afterForward=${productAfterForward.scrollY}`,
    )

    // Browser Back twice: PDP -> Categories -> Home (must restore Home scroll position within strict tolerance)
    await page.goBack()
    await page.waitForURL((url) => url.pathname === "/categories")
    await waitForSettledScroll(page, 300)
    await page.goBack()
    await page.waitForURL((url) => url.pathname === "/")
    await waitForSettledScroll(page, 400)
    const homeAfterBack = await readScrollMetrics(page)
    assert.ok(
      Math.abs(homeAfterBack.scrollY - homeScrollBefore) <= BACK_FORWARD_TOLERANCE_PX,
      `Back to Home should restore Home scroll within ±${BACK_FORWARD_TOLERANCE_PX}px (${label}): before=${homeScrollBefore}, afterBack=${homeAfterBack.scrollY}`,
    )

    // Browser Forward: Home -> Categories
    await page.goForward()
    await page.waitForURL((url) => url.pathname === "/categories")
    await waitForSettledScroll(page, 400)
    const listingAfterForward = await readScrollMetrics(page)
    assert.ok(
      Math.abs(listingAfterForward.scrollY - listingScrollBefore) <= BACK_FORWARD_TOLERANCE_PX,
      `Forward to Categories should restore Categories scroll within ±${BACK_FORWARD_TOLERANCE_PX}px (${label}): before=${listingScrollBefore}, afterForward=${listingAfterForward.scrollY}`,
    )

    console.log(
      `PASS ${label} (Home ${homeScrollBefore}->Back:${homeAfterBack.scrollY}, Categories ${listingScrollBefore}->BackFromPDP:${listingAfterBack.scrollY}->Fwd:${listingAfterForward.scrollY}, PDP ${settledProductScrollBefore}->Fwd:${productAfterForward.scrollY})`,
    )
  } finally {
    await page.close()
  }
}

async function verifyHydrationFailureScrollRestoration(context, viewport) {
  const label = `hydration-failure ${viewport.width}x${viewport.height}`
  const page = await context.newPage()
  await page.setViewportSize(viewport)
  try {
    await page.goto(`${origin}/`, { waitUntil: "networkidle" })
    await waitForSettledScroll(page, 200)
    const before = await scrollDocumentTo(page, 0.8)
    assert.ok(before > 300, `Expected pre-reload scroll > 300 (${label}), got ${before}`)

    // Block all Next.js client JS chunks on reload so React hydration cannot run
    let blockedChunkCount = 0
    const blockJsRoute = (route) => {
      blockedChunkCount++
      return route.abort()
    }
    await page.route(`${origin}/_next/static/chunks/**`, blockJsRoute)
    try {
      await page.reload({ waitUntil: "load" })
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      )
      await delay(300)
    } finally {
      await page.unroute(`${origin}/_next/static/chunks/**`, blockJsRoute)
    }

    assert.ok(blockedChunkCount > 0, `Expected JS chunks to be blocked (${label})`)
    const after = await readScrollMetrics(page)
    assert.equal(after.navType, "reload", `Expected reload navType (${label})`)
    assert.equal(after.scrollY, 0, `Reload with failed hydration must still reset scrollY=0 (${label}), got ${after.scrollY}`)
    assert.equal(
      after.scrollRestoration,
      "auto",
      `Reload with failed hydration must still restore history.scrollRestoration="auto" (${label}), got ${after.scrollRestoration}`,
    )
    console.log(
      `PASS ${label} (blockedChunks=${blockedChunkCount}, scroll ${before}->${after.scrollY}, scrollRestoration=${after.scrollRestoration})`,
    )
  } finally {
    await page.close()
  }
}

async function verifyHashAnchors(context, viewport) {
  const label = `hash-anchor ${viewport.width}x${viewport.height}`
  const page = await context.newPage()
  await page.setViewportSize(viewport)
  try {
    // Direct visit to hash anchor
    await page.goto(`${origin}/#home-faq-title`, { waitUntil: "networkidle" })
    await waitForSettledScroll(page, 400)
    const directMetrics = await readScrollMetrics(page)
    assert.equal(directMetrics.url, "/#home-faq-title", `Expected hash preserved (${label})`)
    assert.ok(directMetrics.scrollY > 200, `Expected direct hash visit to scroll to FAQ (${label}), got ${directMetrics.scrollY}`)

    // Reload with hash anchor -> must preserve target, NOT reset to 0
    await page.reload({ waitUntil: "load" })
    await waitForSettledScroll(page, 500)
    const reloadMetrics = await readScrollMetrics(page)
    assert.equal(reloadMetrics.url, "/#home-faq-title", `Expected hash preserved on reload (${label})`)
    assert.ok(
      reloadMetrics.scrollY > 200,
      `Expected hash reload to preserve anchor position instead of resetting to 0 (${label}), got ${reloadMetrics.scrollY}`,
    )

    // In-page hash navigation from top of /
    await page.goto(`${origin}/`, { waitUntil: "networkidle" })
    await waitForSettledScroll(page, 200)
    assert.equal((await readScrollMetrics(page)).scrollY, 0, `Fresh / starts at 0 (${label})`)
    await page.evaluate(() => {
      const a = document.createElement("a")
      a.href = "#home-faq-title"
      a.textContent = "Jump to FAQ"
      document.body.prepend(a)
      a.click()
    })
    await delay(300)
    const inPageMetrics = await readScrollMetrics(page)
    assert.equal(inPageMetrics.url, "/#home-faq-title", `Expected in-page hash URL (${label})`)
    assert.ok(inPageMetrics.scrollY > 200, `Expected in-page hash link to scroll to FAQ (${label}), got ${inPageMetrics.scrollY}`)

    console.log(
      `PASS ${label} (direct=${directMetrics.scrollY}, reload=${reloadMetrics.scrollY}, inPage=${inPageMetrics.scrollY})`,
    )
  } finally {
    await page.close()
  }
}

let browser
let firefoxTempHome
try {
  for (let attempt = 0; ; attempt++) {
    if (attempt === 60 || storefront.exitCode !== null) throw new Error("Fixture storefront failed to start")
    try {
      if ((await fetch(`${origin}/robots.txt`, { signal: AbortSignal.timeout(2000) })).ok) break
    } catch {}
    await delay(500)
  }
  // Warm up cold dev compilation for / before opening Playwright pages
  await fetch(`${origin}/`, { signal: AbortSignal.timeout(30_000) }).catch(() => {})

  if (browserName === "firefox") {
    const launchOptions = {}
    if (process.platform === "darwin" && !process.env.CFFIXED_USER_HOME) {
      // macOS CoreFoundation ignores HOME and resolves ~/Library/Application Support/Firefox,
      // which can fail with "Could not find profile folder" under TCC/sandbox restrictions.
      firefoxTempHome = mkdtempSync(join(tmpdir(), "petshop-firefox-home-"))
      launchOptions.env = { ...process.env, CFFIXED_USER_HOME: firefoxTempHome }
    }
    browser = await playwright.firefox.launch(launchOptions)
  } else if (browserName === "webkit") {
    browser = await playwright.webkit.launch()
  } else {
    browser = await playwright.chromium.launch({ channel: "chrome" })
  }
  console.log(`Running browser suite on ${browserName} (${browser.version()}) against ${storefrontMode}`)
  const context = await browser.newContext()
  context.on("page", (page) => {
    page.on("pageerror", (error) => console.error("[pageerror]", error))
  })
  await context.route((url) => url.origin !== origin, (route) => route.abort())
  if (storefrontMode === "prod") {
    // In production, Nginx proxies /api/commerce/store/* to Medusa; emulate that proxy for next start.
    await context.route(`${origin}/api/commerce/store/**`, async (route) => {
      const reqUrl = new URL(route.request().url())
      const target = `${upstreamOrigin}${reqUrl.pathname.replace(/^\/api\/commerce/, "")}${reqUrl.search}`
      const res = await fetch(target)
      await route.fulfill({
        status: res.status,
        headers: { "content-type": res.headers.get("content-type") || "application/json" },
        body: await res.text(),
      })
    })
  }

  await verifyHomepage(context, { width: 1280, height: 900 })
  console.log("PASS homepage FAQ & absent shopping-links at 1280x900")
  await verifyHomepage(context, { width: 390, height: 844 })
  console.log("PASS homepage FAQ & absent shopping-links at 390x844")

  await verifyDesktopCategorySidebar(context)
  console.log("PASS desktop category sidebar (no counts, nested links, indentation, active states) at 1280x900")
  await verifyMobileCategorySidebar(context)
  console.log("PASS mobile BottomSheet category sidebar (no counts, nested links, indentation, active states) at 390x844")

  await verifyNewestProductsAppend(context)
  console.log("PASS newest category products append without moving the first row")

  // SCROLL-01..SCROLL-04 browser verification
  await verifyHomepageReloadScroll(context, { width: 1280, height: 900 })
  await verifyHomepageReloadScroll(context, { width: 390, height: 844 })

  await verifyCategoryListingReloadScroll(context, {
    path: "/categories",
    expectedFirstProduct: "Fixture product 24",
    expectedPageTwoProduct: "Fixture product 12",
    viewport: { width: 1280, height: 900 },
  })
  await verifyCategoryListingReloadScroll(context, {
    path: "/categories",
    expectedFirstProduct: "Fixture product 24",
    expectedPageTwoProduct: "Fixture product 12",
    viewport: { width: 390, height: 844 },
  })
  await verifyCategoryListingReloadScroll(context, {
    path: "/categories/dogs?category=dry-dog-food&sortBy=price_asc",
    expectedFirstProduct: "Fixture product 1",
    expectedPageTwoProduct: "Fixture product 13",
    viewport: { width: 1280, height: 900 },
  })
  await verifyCategoryListingReloadScroll(context, {
    path: "/categories/dogs?category=dry-dog-food&sortBy=price_asc",
    expectedFirstProduct: "Fixture product 1",
    expectedPageTwoProduct: "Fixture product 13",
    viewport: { width: 390, height: 844 },
  })
  await verifyCategoryListingReloadScroll(context, {
    path: "/categories/dogs?category=dry-dog-food&sortBy=price_asc",
    expectedFirstProduct: "Fixture product 1",
    expectedPageTwoProduct: "Fixture product 13",
    viewport: { width: 1280, height: 900 },
    delayMs: 450,
  })

  await verifyBackForwardAndProductReturn(context, { width: 1280, height: 900 })
  await verifyBackForwardAndProductReturn(context, { width: 390, height: 844 })

  await verifyHashAnchors(context, { width: 1280, height: 900 })
  await verifyHashAnchors(context, { width: 390, height: 844 })

  await verifyHydrationFailureScrollRestoration(context, { width: 1280, height: 900 })
  await verifyHydrationFailureScrollRestoration(context, { width: 390, height: 844 })

  await context.close()
} catch (error) {
  console.error(serverLog)
  throw error
} finally {
  await browser?.close()
  if (firefoxTempHome) {
    try {
      rmSync(firefoxTempHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch {}
  }
  await stopStorefront()
  upstream.close()
  upstream.closeAllConnections()
}
