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
    const order = searchParams.get("order")
    if (order === "created_at" || order === "-created_at") {
      const offset = Number(searchParams.get("offset") ?? 0)
      const limit = Number(searchParams.get("limit") ?? 12)
      const products = Array.from({ length: 24 }, (_, index) => {
        const number = order === "-created_at" ? 24 - index : index + 1
        return {
          id: `prod_category_fixture_${number}`,
          title: `Fixture product ${number}`,
          handle: `category-fixture-${number}`,
          created_at: new Date(Date.UTC(2026, 0, number)).toISOString(),
          variants: [],
        }
      })
      return reply({ products: products.slice(offset, offset + limit), count: products.length, offset, limit })
    }
    return reply({ products: [], count: 0, offset: 0, limit: 12 })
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
