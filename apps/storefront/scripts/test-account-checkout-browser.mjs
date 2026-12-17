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

function gate() {
  let release
  const promise = new Promise((resolve) => { release = resolve })
  return { promise, release }
}

async function waitForGate(signal, description) {
  const timeout = new AbortController()
  try {
    await Promise.race([
      signal.promise,
      delay(15_000, undefined, { signal: timeout.signal }).then(() => {
        throw new Error(`Timed out waiting for ${description}`)
      }),
    ])
  } finally {
    timeout.abort()
  }
}

async function listen(server) {
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return server.address().port
}

const country = { iso_2: "ir", display_name: "Iran" }
const region = { id: "reg_fixture", name: "Iran", currency_code: "irr", countries: [country] }
const address = {
  id: "addr_fixture", first_name: "Fixture", last_name: "Customer",
  address_1: "Fixture Street", city: "Tehran", province: "Tehran", country_code: "ir",
  postal_code: "1234567890", phone: "09120000000",
}
const initialCustomer = {
  id: "cus_fixture", first_name: "Fixture", last_name: "Customer", phone: address.phone,
  email: "fixture@example.test", addresses: [address], orders: [],
}
const cartId = "cart_fixture"
const cartPath = `/store/carts/${cartId}`
let customer
let quantities
let updates
let removal
let quantityResponse
let addressRegionResponse
let delayNextCustomerRead
let quoteResponse
let staleQuoteResponse
let paymentResponse
let unitPrice
let gatewayLinksCreated
const pendingGates = new Set()
let revision
let invalidQuote
let submittedQuote
let paymentConflict
let removedLineQuote
let paymentAttempts
let walletBalance
let walletPaymentResponse
let walletPaymentAttempts
const homeProduct = {
  id: "prod_home_fixture", title: "Home fixture", handle: "home-fixture",
  variants: [{
    id: "variant_home_fixture", manage_inventory: false,
    calculated_price: { calculated_amount: 150_000, original_amount: 150_000, currency_code: "irr" },
  }],
}

function cart() {
  const items = Object.entries(quantities).map(([id, quantity]) => ({
    id, quantity, product_title: `Product ${id}`, product_handle: `product-${id}`,
    variant_id: id === "home" ? homeProduct.variants[0].id : undefined,
    title: `Product ${id}`, unit_price: unitPrice,
    subtotal: quantity * unitPrice, original_subtotal: quantity * unitPrice,
    total: quantity * unitPrice, original_total: quantity * unitPrice,
    tax_total: 0, original_tax_total: 0, discount_total: 0, discount_tax_total: 0,
  }))
  const total = items.reduce((sum, item) => sum + item.total, 0)
  return {
    id: cartId, currency_code: "irr", region_id: region.id, region, items,
    customer_id: customer.id, email: customer.email, shipping_address: address,
    shipping_methods: [{ id: "shipping_fixture", amount: 0 }],
    subtotal: total, item_subtotal: total, total, shipping_total: 0,
    tax_total: 0, discount_total: 0,
  }
}

async function body(req) {
  let chunks = ""
  for await (const chunk of req) chunks += chunk
  return JSON.parse(chunks || "{}")
}

async function fixture(req, res) {
  const { pathname, searchParams } = new URL(req.url, "http://fixture")
  const reply = (data, status = 200) =>
    res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(data))

  if (pathname === "/store/customers/me") {
    assert.equal(req.headers.authorization, "Bearer fixture")
    if (req.method === "POST") customer = { ...customer, ...await body(req) }
    if (searchParams.has("fields") && delayNextCustomerRead) {
      delayNextCustomerRead = false
      await delay(350)
    }
    return reply({ customer })
  }
  if (pathname === "/store/customers/me/wallet") return reply({ wallet: { balance: walletBalance } })
  if (pathname === "/store/orders") return reply({ orders: [], count: 0, offset: 0, limit: 10 })
  if (pathname === "/store/orders/order_wallet_fixture") {
    return reply({
      order: {
        id: "order_wallet_fixture",
        display_id: 1001,
        currency_code: "irr",
        total: cart().total,
      },
    })
  }
  if (pathname === "/store/regions") {
    addressRegionResponse?.started.release()
    await addressRegionResponse?.promise
    return reply({ regions: [region], count: 1 })
  }
  if (pathname === "/store/product-categories") {
    return reply({ product_categories: [{ id: "pcat_fixture", name: "Fixture", handle: "fixture" }], count: 1 })
  }
  if (pathname === "/store/payment-providers") {
    return reply({ payment_providers: [{
      id: "pp_sep_sep", is_enabled: true, min_amount: 100, max_amount: 100_000_000,
    }] })
  }
  if (pathname === "/store/products") return reply({ products: [homeProduct], count: 1 })
  if (pathname === "/api/home-page") return reply({ data: null })
  if (pathname === "/api/articles") {
    return reply({ data: [], meta: { pagination: { page: 1, pageSize: 1, pageCount: 0, total: 0 } } })
  }
  if (pathname === cartPath) return reply({ cart: cart() })
  if (pathname === `${cartPath}/line-items` && req.method === "POST") {
    const { variant_id, quantity } = await body(req)
    assert.equal(variant_id, homeProduct.variants[0].id)
    quantities.home = quantity
    return reply({ cart: cart() })
  }
  if (pathname === `${cartPath}/refresh-pricing`) {
    if (staleQuoteResponse) {
      const held = staleQuoteResponse
      staleQuoteResponse = undefined
      const previousPrice = unitPrice
      if (held.staleUnitPrice !== undefined) unitPrice = held.staleUnitPrice
      const staleSnapshot = cart()
      unitPrice = previousPrice
      const staleRevision = `quote-stale-${++revision}`
      pendingGates.add(held)
      held.started.release()
      try {
        await held.promise
      } finally {
        pendingGates.delete(held)
      }
      return reply({ cart: staleSnapshot, price_changed: true, quote_revision: staleRevision })
    }
    const held = quoteResponse
    held?.started.release()
    if (await held?.promise === "fail") {
      return reply({ message: "Fixture pricing unavailable" }, 503)
    }
    const snapshot = cart()
    if (removedLineQuote) {
      const stale = removedLineQuote
      removedLineQuote = undefined
      return reply({ cart: stale, price_changed: false, quote_revision: "removed-line" })
    }
    if (invalidQuote) {
      invalidQuote = false
      return reply({ cart: snapshot, price_changed: false })
    }
    return reply({ cart: snapshot, price_changed: held?.priceChanged ?? false, quote_revision: `quote-${++revision}` })
  }
  if (pathname === `${cartPath}/sep-payment`) {
    submittedQuote = (await body(req)).quote_revision
    paymentAttempts.push(submittedQuote)
    if (paymentConflict) {
      const conflict = paymentConflict
      paymentConflict = undefined
      removedLineQuote = conflict
      return reply({
        type: "conflict", code: "cart_price_changed", message: "Fixture conflict",
        previous_total: cart().total, current_total: conflict.total, currency_code: "irr",
      }, 409)
    }
    if (paymentResponse) {
      const held = paymentResponse
      paymentResponse = undefined
      pendingGates.add(held)
      held.started.release()
      let outcome
      try {
        outcome = await held.promise
      } finally {
        pendingGates.delete(held)
      }
      if (outcome?.driftUnitPrice) {
        const previousTotal = cart().total
        unitPrice = outcome.driftUnitPrice
        const driftedCart = cart()
        const driftedRevision = `quote-${++revision}`
        return reply({
          type: "conflict", code: "cart_price_changed", message: "Fixture price drifted",
          cart: driftedCart, quote_revision: driftedRevision,
          previous_total: previousTotal, current_total: driftedCart.total, currency_code: "irr",
        }, 409)
      }
    }
    gatewayLinksCreated += 1
    return reply({ status: "ready", payment_url: `${origin}/robots.txt?fixture-payment=1` })
  }
  if (pathname === `${cartPath}/complete-with-store-credit`) {
    const submitted = (await body(req)).quote_revision
    walletPaymentAttempts.push(submitted)
    if (walletPaymentResponse) {
      const held = walletPaymentResponse
      walletPaymentResponse = undefined
      pendingGates.add(held)
      held.started.release()
      let outcome
      try {
        outcome = await held.promise
      } finally {
        pendingGates.delete(held)
      }
      if (outcome?.errorMessage) {
        return reply({ message: outcome.errorMessage }, outcome.status ?? 400)
      }
      return reply({
        success: true,
        cart_id: cartId,
        order_id: outcome?.orderId ?? "order_wallet_fixture",
        wallet: { balance: Math.max(0, walletBalance - cart().total) },
      })
    }
    return reply({
      success: true,
      cart_id: cartId,
      order_id: "order_wallet_fixture",
      wallet: { balance: Math.max(0, walletBalance - cart().total) },
    })
  }
  if (pathname.startsWith(`${cartPath}/line-items/`)) {
    const id = pathname.split("/").at(-1)
    if (req.method === "DELETE") {
      removal.started.release()
      if (await removal.promise === "fail") return reply({ message: "Fixture removal failed" }, 400)
      delete quantities[id]
      return reply({ id, object: "line-item", deleted: true, parent: cart() })
    }

    const { quantity } = await body(req)
    updates.push([id, quantity])
    if (quantityResponse?.id === id) {
      const held = quantityResponse
      const oldCart = cart()
      held.started.release()
      const outcome = await held.promise
      quantityResponse = undefined
      if (outcome === "fail") return reply({ message: "Fixture quantity failed" }, 400)
      if (outcome === "stale") return reply({ cart: oldCart })
    }
    if (!(id in quantities)) return reply({ message: "Removed line received an update" }, 404)
    quantities[id] = quantity
    return reply({ cart: cart() })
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
  NEXT_PUBLIC_PAYMENT_PROVIDER_MODE: "mock",
})
let serverLog = ""
for (const stream of [storefront.stdout, storefront.stderr]) {
  stream.on("data", (chunk) => { serverLog = (serverLog + chunk).slice(-20_000) })
}

let browser
async function withPage(run) {
  customer = { ...initialCustomer }
  quantities = { a: 2, b: 2 }
  unitPrice = 150_000
  gatewayLinksCreated = 0
  updates = []
  revision = 0
  invalidQuote = false
  submittedQuote = paymentConflict = removedLineQuote = undefined
  paymentAttempts = []
  walletBalance = 0
  walletPaymentAttempts = []
  const context = await browser.newContext()
  await context.addCookies([
    { name: "_medusa_jwt", value: "fixture", url: origin },
    { name: "_medusa_cart_id", value: cartId, url: origin },
  ])
  await context.route((url) => url.origin !== origin, (route) => route.abort())
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const browserErrors = []
  page.on("pageerror", (error) => browserErrors.push(error.message))
  page.on("console", (message) => {
    if (message.type() === "error") browserErrors.push(message.text())
  })
  page.on("requestfailed", (request) => {
    if (request.url().startsWith(origin)) {
      browserErrors.push(`${request.method()} ${request.url()} ${request.failure()?.errorText}`)
    }
  })
  try {
    await run(page)
  } catch (error) {
    console.error("Page at failure", page.url(), await page.locator("body").innerText().catch(() => ""))
    console.error(browserErrors)
    throw error
  } finally {
    removal?.release()
    quoteResponse?.release()
    staleQuoteResponse?.release()
    paymentResponse?.release()
    walletPaymentResponse?.release()
    quantityResponse?.release()
    for (const held of pendingGates) held.release()
    pendingGates.clear()
    removal = quoteResponse = staleQuoteResponse = paymentResponse = walletPaymentResponse = quantityResponse = undefined
    delayNextCustomerRead = false
    await context.close()
  }
}

const formSelector = '[data-testid="profile-page-wrapper"]'
async function profile(timing, navigation) {
  await withPage(async (page) => {
    const diagnostics = []
    const capture = (message) => {
      if (/hydrat|server.rendered HTML|Minified React error #(?:418|423|425)/i.test(message)) {
        diagnostics.push(message)
      }
    }
    page.on("pageerror", (error) => capture(error.message))
    page.on("console", (message) => {
      if (["error", "warning"].includes(message.type())) capture(message.text())
    })
    await page.addInitScript((selector) => {
      const observer = new MutationObserver(() => {
        window.firstProfileWrapper ??= document.querySelector(selector)
      })
      observer.observe(document, { childList: true, subtree: true })
    }, formSelector)

    const bridge = gate()
    const bridgeStarted = gate()
    let holdBridge = true
    await page.route("**/api/app/customer/me", async (route) => {
      if (holdBridge) {
        bridgeStarted.release()
        await bridge.promise
      }
      await route.fulfill({ json: { customer } })
    })
    const wrapper = page.locator(formSelector)
    const header = page.getByTestId("nav-account-trigger")
    if (navigation === "reload") {
      holdBridge = false
      await page.goto(`${origin}/account/profile`, { waitUntil: "commit" })
      await page.getByTestId("profile-form").waitFor()
      diagnostics.length = 0
      holdBridge = true
      if (timing === "warm") delayNextCustomerRead = true
      const reloading = page.reload({ waitUntil: "commit" })
      await reloading
      await waitForGate(bridgeStarted, "customer bridge request")
      if (timing === "warm") {
        bridge.release()
        await header.waitFor()
      } else {
        await wrapper.waitFor()
        await wrapper.locator('section > div[aria-hidden="true"]').waitFor()
        bridge.release()
      }
    } else {
      await page.goto(`${origin}/account/orders`, { waitUntil: "commit" })
      await waitForGate(bridgeStarted, "customer bridge request")
      if (timing === "warm") {
        bridge.release()
        await header.waitFor()
      }
      await page.getByTestId("no-orders-container").waitFor()
      await page.evaluate(() => { window.fromOrders = true })
      const profileLink = page.getByTestId("account-page").locator('a[href="/account/profile"]:visible')
      await profileLink.click()
      await page.waitForURL("**/account/profile", { waitUntil: "commit" })
      assert.ok(await page.evaluate(() => window.fromOrders), "Expected client navigation")
      if (timing === "delayed") bridge.release()
    }

    const first = page.getByTestId("profile-first-name-input")
    const last = page.getByTestId("profile-last-name-input")
    await first.waitFor()
    await page.waitForFunction(() => document.querySelector("#profile-first-name")?.value === "Fixture")
    const form = page.getByTestId("profile-form")
    await form.getByRole("heading", { name: "Fixture Customer" }).waitFor()
    const save = page.getByTestId("profile-save-button")
    await first.fill("")
    await save.click()
    await page.getByTestId("profile-form-error").waitFor()
    await first.fill("Updated")
    await last.fill("Name")
    await save.click()
    await page.getByTestId("profile-form-success").waitFor()
    await form.getByRole("heading", { name: "Updated Name" }).waitFor()
    assert.equal(customer.first_name, "Updated")
    assert.equal(customer.last_name, "Name")
    assert.ok(await wrapper.evaluate((node) => window.firstProfileWrapper === node), "Profile subtree was replaced")
    assert.deepEqual(diagnostics, [])
  })
  console.log(`PASS profile ${navigation} with ${timing} customer response`)
}

const addressWrapper = '[data-testid="addresses-page-wrapper"]'

async function addresses(timing, navigation, coldRegion = false) {
  await withPage(async (page) => {
    const diagnostics = []
    const capture = (message) => {
      if (/hydrat|server.rendered HTML|Minified React error #(?:418|423|425)/i.test(message)) {
        diagnostics.push(message)
      }
    }
    page.on("pageerror", (error) => capture(error.message))
    page.on("console", (message) => {
      if (["error", "warning"].includes(message.type())) capture(message.text())
    })
    await page.addInitScript((selector) => {
      const observer = new MutationObserver(() => {
        window.firstAddressWrapper ??= document.querySelector(selector)
        window.firstAddressSection ??= window.firstAddressWrapper?.querySelector("section")
      })
      observer.observe(document, { childList: true, subtree: true })
    }, addressWrapper)

    const bridge = gate()
    const bridgeStarted = gate()
    let holdBridge = navigation !== "reload"
    await page.route("**/api/app/customer/me", async (route) => {
      if (holdBridge) {
        bridgeStarted.release()
        await bridge.promise
      }
      await route.fulfill({ json: { customer } })
    })
    if (timing === "warm") bridge.release()
    else customer = { ...customer, addresses: [] }

    try {
      if (coldRegion) addressRegionResponse = { ...gate(), started: gate() }
      if (navigation === "cold document") {
        await page.goto(`${origin}/account/addresses`, { waitUntil: "commit" })
      } else if (navigation === "reload") {
        await page.goto(`${origin}/account/addresses`, { waitUntil: "commit" })
        await page.getByTestId("add-address-card").waitFor()
        holdBridge = true
        await page.reload({ waitUntil: "commit" })
      } else {
        await page.goto(`${origin}/account/orders`, { waitUntil: "commit" })
        await page.getByTestId("no-orders-container").waitFor()
        if (timing === "warm") await page.getByTestId("nav-account-trigger").waitFor()
        await page.evaluate(() => { window.fromOrders = true })
        await page.getByTestId("account-page").locator('a[href="/account/addresses"]:visible').click()
      }

      if (coldRegion) {
        await waitForGate(addressRegionResponse.started, "Iran region prefetch")
        addressRegionResponse.release()
      }

      if (navigation === "navigation") {
        await page.waitForURL("**/account/addresses", { waitUntil: "commit" })
        assert.ok(await page.evaluate(() => window.fromOrders), "Expected client navigation")
      }

      const wrapper = page.locator(addressWrapper)
      await wrapper.waitFor()
      if (timing === "delayed") {
        await waitForGate(bridgeStarted, "shared customer query")
        // The streamed address HTML has arrived while the bridge is held.
        await page.waitForFunction(() => window.firstAddressWrapper)
        bridge.release()
      }
      const add = wrapper.getByTestId("add-address-card")
      await add.click()
      await page.getByRole("dialog").waitFor()
      await page.keyboard.press("Escape")
      await page.getByRole("dialog").waitFor({ state: "hidden" })
      if (timing === "warm") await wrapper.getByText(address.address_1, { exact: false }).waitFor()
      else await wrapper.getByRole("heading", { name: strings.addresses.empty.title }).waitFor()
      assert.ok(await wrapper.evaluate((node) =>
        window.firstAddressWrapper === node &&
        window.firstAddressSection === node.querySelector("section"),
      ), "Address book subtree was replaced")

      await page.evaluate(() => { window.fromAddresses = true })
      await page.getByTestId("account-page").locator('a[href="/account/profile"]:visible').click()
      await page.getByTestId("profile-form").waitFor()
      assert.ok(await page.evaluate(() => window.fromAddresses), "Expected client navigation to profile")
      assert.deepEqual(diagnostics, [])
    } finally {
      bridge.release()
      addressRegionResponse?.release()
      addressRegionResponse = undefined
    }
  })
  console.log(`PASS addresses ${navigation} with ${timing} customer response${coldRegion ? " and delayed region prefetch" : " and warm region"}`)
}

async function checkout(scenario) {
  await withPage(async (page) => {
    await page.goto(`${origin}/account/checkout`, { waitUntil: "commit" })
    const buy = page.getByRole("button", { name: strings.checkout.reviewStep.paymentButton })
    await page.getByRole("button", { name: strings.checkout.addressStep.reviewButton }).click()
    await buy.and(page.locator(":enabled")).waitFor()
    const line = (id) => page.locator("article").filter({ has: page.getByRole("heading", { name: `Product ${id}` }) })
    const plus = (id) => line(id).getByRole("button", { name: strings.cart.increaseQuantity })
    const remove = line("a").getByRole("button", { name: strings.cart.remove })
    const retry = page.getByRole("button", { name: strings.checkout.reviewStep.retryRefresh })
    const quantity = (id) => line(id).getByLabel(strings.cart.quantity, { exact: true })
    removal = { ...gate(), started: gate() }

    if (scenario === "late quantity") {
      quantityResponse = { ...gate(), id: "a", started: gate() }
      const held = quantityResponse
      await page.evaluate((label) => {
        for (const button of document.querySelectorAll("article button")) {
          if (button.getAttribute("aria-label") === label) button.click()
        }
      }, strings.cart.increaseQuantity)
      await waitForGate(held.started, "quantity request")
      assert.ok(await buy.isDisabled())
      await buy.evaluate((button) => button.click())
      assert.deepEqual(paymentAttempts, [])
      await remove.click()
      await waitForGate(removal.started, "removal request")
      assert.ok(await buy.isDisabled())
      removal.release()
      await line("a").waitFor({ state: "detached" })
      assert.ok(await buy.isDisabled())
      assert.equal(await quantity("b").textContent(), "3")
      await buy.evaluate((button) => button.click())
      assert.deepEqual(paymentAttempts, [])
      assert.deepEqual(updates, [["a", 3]])
      invalidQuote = true
      held.release("stale")
    } else {
      // Dispatch both clicks in one React event turn to exercise the handler
      // before React commits the pending-removal disabled button.
      await line("a").evaluate((article, { increase, removeLabel, draftFirst }) => {
        const buttons = [...article.querySelectorAll("button")]
        const increment = buttons.find((button) => button.getAttribute("aria-label") === increase)
        const removeButton = buttons.find((button) => button.textContent.includes(removeLabel))
        if (draftFirst) increment.click()
        removeButton.click()
        increment.click()
      }, { increase: strings.cart.increaseQuantity, removeLabel: strings.cart.remove, draftFirst: scenario === "failure" })
      await waitForGate(removal.started, "removal request")
      assert.ok(await plus("a").isDisabled())
      assert.equal(await quantity("a").textContent(), scenario === "failure" ? "3" : "2")
      assert.ok(await buy.isDisabled())
      await plus("b").click()
      assert.equal(await quantity("b").textContent(), "3")
      assert.deepEqual(updates, [])
      invalidQuote = scenario === "success"
      removal.release(scenario === "failure" ? "fail" : undefined)
    }

    await retry.and(page.locator(":enabled")).waitFor()
    assert.ok(await buy.isDisabled())
    if (scenario === "failure") {
      assert.ok(await plus("a").isEnabled())
      assert.equal(await quantity("a").textContent(), "3")
    } else {
      await line("a").waitFor({ state: "detached" })
    }
    quoteResponse = { ...gate(), started: gate() }
    await retry.click()
    await waitForGate(quoteResponse.started, "Retry quote request")
    assert.ok(await buy.isDisabled())
    quoteResponse.release()
    await buy.and(page.locator(":enabled")).waitFor()
    assert.deepEqual(updates, {
      success: [["b", 3]],
      failure: [["a", 3], ["b", 3]],
      "late quantity": [["a", 3], ["b", 3]],
    }[scenario])
    assert.equal(await quantity("b").textContent(), "3")
    assert.deepEqual(paymentAttempts, [])
    const acceptedRevision = `quote-${revision}`
    if (scenario === "late quantity") {
      assert.equal(await line("a").count(), 0)
      await assertCachedCartLines(page, ["b"], [3])
    }
    await buy.click()
    await page.waitForURL("**/robots.txt?fixture-payment=1")
    assert.deepEqual(paymentAttempts, [acceptedRevision])
  })
  console.log(`PASS checkout delayed removal ${scenario}`)
}

async function assertCachedCartLines(page, expectedIds, expectedQuantities, expectedTotal) {
  await page.getByRole("button", { name: "Open Tanstack query devtools" }).click()
  for (const key of ["current", "checkout"]) {
    await page.getByLabel(`Query key ["carts","${key}"]`, { exact: true }).click()
    await page.getByRole("button", { name: "Bulk Edit Data" }).click()
    const editor = page.getByRole("textbox", { name: "Edit query data as JSON" })
    const snapshot = JSON.parse(await editor.inputValue())
    assert.equal(snapshot.id, cartId)
    assert.deepEqual(snapshot.items.map(({ id }) => id), expectedIds, `Unexpected lines in ${key} cart cache`)
    if (expectedQuantities) {
      assert.deepEqual(snapshot.items.map(({ quantity }) => quantity), expectedQuantities)
    }
    if (expectedTotal !== undefined) {
      assert.equal(snapshot.total, expectedTotal, `Unexpected total in ${key} cart cache`)
    }
    await page.getByRole("button", { name: "Cancel", exact: true }).click()
  }
  await page.getByRole("button", { name: "Close Tanstack query devtools", exact: true }).click()
}

async function observeReleasedServerAction(page, releaseFn) {
  const responsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    new URL(response.url()).pathname === "/account/checkout" &&
    Boolean(response.request().headers()["next-action"]),
  )
  releaseFn()
  const response = await responsePromise
  assert.equal(response.status(), 200)
  await page.evaluate(() => new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  ))
}

async function checkoutQuote08(drift) {
  await withPage(async (page) => {
    await page.goto(`${origin}/account/checkout`, { waitUntil: "commit" })
    const buy = page.getByRole("button", { name: strings.checkout.reviewStep.paymentButton })
    const enabledBuy = buy.and(page.locator(":enabled"))
    const line = (id) => page.locator("article").filter({ has: page.getByRole("heading", { name: `Product ${id}` }) })
    const plus = (id) => line(id).getByRole("button", { name: strings.cart.increaseQuantity })
    const minus = (id) => line(id).getByRole("button", { name: strings.cart.decreaseQuantity })
    const quantity = (id) => line(id).getByLabel(strings.cart.quantity, { exact: true })
    const totalEl = page.locator('[data-testid="cart-total"]')

    await page.getByRole("button", { name: strings.checkout.addressStep.reviewButton }).click()
    await enabledBuy.waitFor()

    let qty3Gate
    if (!drift) {
      // Unresolved current quantity edit (debounce -> in-flight save) keeps payment disabled and serializes line-item saves.
      qty3Gate = { ...gate(), id: "a", started: gate() }
      quantityResponse = qty3Gate
      await plus("a").click()
      assert.equal(await quantity("a").textContent(), "3")
      assert.ok(await buy.isDisabled())
      await page.getByText(strings.checkout.reviewStep.pendingUpdateDisabled).waitFor()
      await buy.evaluate((button) => button.click())
      assert.deepEqual(paymentAttempts, [])

      await waitForGate(qty3Gate.started, "first quantity save")
      assert.ok(await buy.isDisabled())
      await buy.evaluate((button) => button.click())
      assert.deepEqual(paymentAttempts, [])
      assert.ok(await plus("a").isDisabled())
      assert.ok(await minus("a").isDisabled())
      assert.ok(await plus("b").isDisabled())
    }

    // Hold superseded qty-3 quote (distinguishable 600,000 IRR total) and release it while qty-4 save is in flight.
    // Note: Next.js AppRouterActionQueue serializes Server Actions (refreshCartPricing, initiateSepCheckout), while
    // cartService.updateLineItem runs directly over client HTTP and overlaps with the held qty-3 quote Server Action.
    const staleDraftQuote = { ...gate(), started: gate(), staleUnitPrice: 120_000 }
    staleQuoteResponse = staleDraftQuote
    if (qty3Gate) qty3Gate.release()
    else await plus("a").click()
    await waitForGate(staleDraftQuote.started, "superseded qty-3 quote")
    assert.ok(await buy.isDisabled())
    await buy.evaluate((button) => button.click())
    assert.deepEqual(paymentAttempts, [])

    const qty4Gate = { ...gate(), id: "a", started: gate() }
    quantityResponse = qty4Gate
    await plus("a").click()
    await waitForGate(qty4Gate.started, "qty-4 save")
    await observeReleasedServerAction(page, () => staleDraftQuote.release())
    assert.equal(await quantity("a").textContent(), "4")
    assert.ok(await buy.isDisabled())
    await buy.evaluate((button) => button.click())
    assert.deepEqual(paymentAttempts, [])
    await assertCachedCartLines(page, ["a", "b"], [3, 2], 750_000)

    qty4Gate.release()
    await enabledBuy.waitFor()
    const acceptedRevision = `quote-${revision}`
    assert.equal(await quantity("a").textContent(), "4")
    assert.equal(await totalEl.getAttribute("data-value"), "900000")
    assert.deepEqual(paymentAttempts, [])
    await assertCachedCartLines(page, ["a", "b"], [4, 2], 900_000)

    const payGate = { ...gate(), started: gate() }
    paymentResponse = payGate
    await buy.click()
    await waitForGate(payGate.started, "in-flight SEP payment")
    assert.deepEqual(paymentAttempts, [acceptedRevision])
    assert.equal(gatewayLinksCreated, 0)
    assert.equal(await quantity("a").textContent(), "4")
    assert.equal(await totalEl.getAttribute("data-value"), "900000")

    if (!drift) {
      payGate.release()
      await page.waitForURL("**/robots.txt?fixture-payment=1")
      assert.deepEqual(paymentAttempts, [acceptedRevision])
      assert.equal(gatewayLinksCreated, 1)
    } else {
      payGate.release({ driftUnitPrice: 200_000 })
      const notice = page.locator('[role="alert"]').filter({ hasText: strings.checkout.reviewStep.priceChangedTitle })
      await notice.waitFor()
      await enabledBuy.waitFor()
      assert.equal(new URL(page.url()).pathname, "/account/checkout")
      await notice.getByText("۹۰٬۰۰۰ تومان").waitFor()
      await notice.getByText("۱۲۰٬۰۰۰ تومان").waitFor()
      assert.equal(await quantity("a").textContent(), "4")
      assert.equal(await totalEl.getAttribute("data-value"), "1200000")
      await assertCachedCartLines(page, ["a", "b"], [4, 2], 1_200_000)
      assert.deepEqual(paymentAttempts, [acceptedRevision])
      assert.equal(gatewayLinksCreated, 0)

      const driftedRevision = `quote-${revision}`
      assert.notEqual(driftedRevision, acceptedRevision)
      await buy.click()
      await page.waitForURL("**/robots.txt?fixture-payment=1")
      assert.deepEqual(paymentAttempts, [acceptedRevision, driftedRevision])
      assert.equal(gatewayLinksCreated, 1)
    }
  })
  console.log(`PASS CHECKOUT-QUOTE-08 (${drift ? "late quote + 409 drift" : "guards + late quote + happy path"})`)
}

async function removedLineCheckout(conflict) {
  await withPage(async (page) => {
    await page.goto(`${origin}/account/checkout`, { waitUntil: "commit" })
    const buy = page.getByRole("button", { name: strings.checkout.reviewStep.paymentButton })
    const enabledBuy = buy.and(page.locator(":enabled"))
    const retry = page.getByRole("button", { name: strings.checkout.reviewStep.retryRefresh })
    const removed = page.locator("article").filter({ has: page.getByRole("heading", { name: "Product a" }) })
    await page.getByRole("button", { name: strings.checkout.addressStep.reviewButton }).click()
    await enabledBuy.waitFor()

    const stale = cart()
    removal = { ...gate(), started: gate() }
    await removed.getByRole("button", { name: strings.cart.remove }).click()
    await waitForGate(removal.started, "removal request")
    if (!conflict) removedLineQuote = stale
    removal.release()
    await removed.waitFor({ state: "detached" })

    const expectedAttempts = []
    if (conflict) {
      await enabledBuy.waitFor()
      paymentConflict = stale
      expectedAttempts.push(`quote-${revision}`)
      await buy.click()
    }
    await retry.and(page.locator(":enabled")).waitFor()
    assert.ok(await buy.isDisabled())
    assert.equal(await removed.count(), 0)
    assert.deepEqual(paymentAttempts, expectedAttempts)
    await assertCachedCartLines(page, ["b"])

    // Give Retry a distinguishable cart as well as a fresh revision.
    quantities.b = 4
    await retry.click()
    await enabledBuy.waitFor()
    assert.equal(await removed.count(), 0)
    const remaining = page.locator("article").filter({ has: page.getByRole("heading", { name: "Product b" }) })
    assert.equal(await remaining.getByLabel(strings.cart.quantity, { exact: true }).textContent(), "4")
    assert.deepEqual(paymentAttempts, expectedAttempts)
    expectedAttempts.push(`quote-${revision}`)
    await buy.click()
    await page.waitForURL("**/robots.txt?fixture-payment=1")
    assert.deepEqual(paymentAttempts, expectedAttempts)
  })
  console.log(`PASS checkout removed line in ${conflict ? "409 recovery" : "HTTP 200 refresh"}`)
}

async function homeToCart({ guest = false, retryPricing = false } = {}) {
  await withPage(async (page) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    quantities = {}
    if (guest) await page.context().clearCookies({ name: "_medusa_jwt" })
    const [firstCustomerRead] = await Promise.all([
      page.waitForResponse((response) => response.url() === `${origin}/api/app/customer/me`),
      page.goto(origin),
    ])
    assert.equal(firstCustomerRead.status(), guest ? 401 : 200)
    await page.getByRole("button", { name: strings.cart.addToCart, exact: true }).click()
    await page.evaluate(() => window.scrollTo(0, 0))
    const headerCart = page.getByTestId("nav-cart-link")
    await headerCart.getByText("1", { exact: true }).waitFor()
    await headerCart.click()
    quoteResponse = { ...gate(), started: gate(), priceChanged: true }
    await page.getByTestId("go-to-cart-button").click()
    await page.waitForURL("**/cart")
    await waitForGate(quoteResponse.started, "cart pricing refresh")
    const cartSummary = page.getByTestId("cart-container")
    const disabledCheckout = cartSummary.locator('button[data-testid="checkout-button"]:disabled')
    await disabledCheckout.waitFor()
    if (retryPricing) {
      quoteResponse.release("fail")
      const retry = cartSummary.getByRole("button", { name: strings.cart.retryRefresh, exact: true })
      await retry.waitFor()
      await disabledCheckout.waitFor()
      quoteResponse = { ...gate(), started: gate(), priceChanged: true }
      await retry.click()
      await waitForGate(quoteResponse.started, "cart pricing retry")
      await disabledCheckout.waitFor()
    }
    quoteResponse.release()
    await cartSummary.getByText(strings.cart.pricesUpdatedNotice, { exact: true }).waitFor()
    if (guest) {
      await disabledCheckout.waitFor()
    } else {
      const checkout = cartSummary.getByRole("link", { name: strings.cart.checkout, exact: true })
      await checkout.waitFor({ timeout: 5000 })
      assert.equal(await checkout.getAttribute("href"), "/account/checkout")
    }
    assert.equal(new URL(await page.evaluate(() => performance.getEntriesByType("navigation")[0].name)).pathname, "/")
  })
  console.log(`PASS homepage to cart checkout (${guest ? "guest" : retryPricing ? "pricing retry" : "signed in"})`)
}

async function checkoutWallet02() {
  await withPage(async (page) => {
    walletBalance = 1_000_000
    await page.goto(`${origin}/account/checkout`, { waitUntil: "commit" })
    const buy = page.getByRole("button", { name: strings.checkout.reviewStep.paymentButton })
    const enabledBuy = buy.and(page.locator(":enabled"))

    await page.getByRole("button", { name: strings.checkout.addressStep.reviewButton }).click()
    await enabledBuy.waitFor()

    const walletMethod = page.getByRole("button", {
      name: new RegExp(strings.checkout.paymentMethod.wallet),
    })
    await walletMethod.click()
    assert.equal(await walletMethod.getAttribute("aria-pressed"), "true")

    const acceptedRevision = `quote-${revision}`
    const firstPayGate = { ...gate(), started: gate() }
    walletPaymentResponse = firstPayGate
    await buy.click()
    await waitForGate(firstPayGate.started, "pending wallet checkout")

    const submittingButton = page.getByRole("button", {
      name: strings.checkout.paymentMethod.walletSubmitting,
      exact: true,
    })
    await submittingButton.waitFor()
    assert.ok(await submittingButton.isDisabled())
    assert.equal(
      await page.getByText(strings.checkout.reviewStep.paymentTodo, { exact: true }).count(),
      0,
    )
    assert.equal(
      await page.getByText(strings.checkout.preparingPayment, { exact: true }).count(),
      0,
    )
    await submittingButton.evaluate((button) => button.click())
    assert.deepEqual(walletPaymentAttempts, [acceptedRevision])

    firstPayGate.release({
      status: 400,
      errorMessage: "Fixture wallet payment failed",
    })
    await enabledBuy.waitFor()
    assert.equal(
      await page.getByText(strings.checkout.paymentMethod.walletSubmitting, { exact: true }).count(),
      0,
    )
    assert.equal(
      await page.getByText(strings.checkout.reviewStep.paymentTodo, { exact: true }).count(),
      0,
    )
    const errorAlert = page
      .locator('[role="alert"]')
      .filter({ hasText: "Fixture wallet payment failed" })
    await errorAlert.waitFor()
    assert.deepEqual(walletPaymentAttempts, [acceptedRevision])

    const retryPayGate = { ...gate(), started: gate() }
    walletPaymentResponse = retryPayGate
    await buy.click()
    await waitForGate(retryPayGate.started, "retry wallet checkout")
    assert.deepEqual(walletPaymentAttempts, [acceptedRevision, acceptedRevision])
    await submittingButton.waitFor()
    assert.ok(await submittingButton.isDisabled())
    assert.equal(
      await page.getByText(strings.checkout.reviewStep.paymentTodo, { exact: true }).count(),
      0,
    )
    assert.equal(await errorAlert.count(), 0)

    retryPayGate.release({ orderId: "order_wallet_fixture" })
    await page.waitForURL("**/payment-result?wallet_success=1&order_id=order_wallet_fixture")
    assert.deepEqual(walletPaymentAttempts, [acceptedRevision, acceptedRevision])
    assert.equal(gatewayLinksCreated, 0)
  })
  console.log("PASS CHECKOUT-WALLET-02 (pending feedback, error restore, explicit retry)")
}

try {
  for (let attempt = 0; ; attempt++) {
    if (attempt === 60 || storefront.exitCode !== null) throw new Error("Fixture storefront failed to start")
    try {
      if ((await fetch(`${origin}/robots.txt`, { signal: AbortSignal.timeout(2000) })).ok) break
    } catch {}
    await delay(500)
  }
  browser = await chromium.launch({ channel: "chrome" })
  const focus = process.argv[2]
  assert.ok(!focus || ["profile", "addresses", "addresses-cold-navigation", "checkout", "checkout-quote-08", "checkout-wallet-02", "home-to-cart"].includes(focus), "Unknown browser test focus")
  if (!focus || focus === "home-to-cart") {
    await homeToCart()
    await homeToCart({ retryPricing: true })
    await homeToCart({ guest: true })
  }
  if (focus === "addresses-cold-navigation") await addresses("delayed", "navigation", true)
  if (!focus || focus === "addresses") {
    await addresses("delayed", "cold document", true)
    for (const navigation of ["reload", "navigation"]) {
      for (const timing of ["delayed", "warm"]) await addresses(timing, navigation)
    }
  }
  if (!focus || focus === "profile") {
    for (const navigation of ["reload", "navigation"]) {
      for (const timing of ["warm", "delayed"]) await profile(timing, navigation)
    }
  }
  if (!focus || focus === "checkout") {
    for (const scenario of ["success", "failure", "late quantity"]) await checkout(scenario)
    await removedLineCheckout(false)
    await removedLineCheckout(true)
  }
  if (!focus || focus === "checkout" || focus === "checkout-quote-08") {
    await checkoutQuote08(false)
    await checkoutQuote08(true)
  }
  if (!focus || focus === "checkout" || focus === "checkout-wallet-02") {
    await checkoutWallet02()
  }
} catch (error) {
  console.error(serverLog)
  throw error
} finally {
  await browser?.close()
  await stopStorefront()
  upstream.close()
  upstream.closeAllConnections()
}
