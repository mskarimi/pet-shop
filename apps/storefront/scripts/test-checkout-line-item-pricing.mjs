import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { QueryClient } from "@tanstack/react-query"
import { createJiti } from "jiti"

const jiti = createJiti(import.meta.url, {
  alias: {
    "@lib": fileURLToPath(new URL("../src/lib", import.meta.url)),
    "@queries": fileURLToPath(new URL("../src/queries", import.meta.url)),
    "@views": fileURLToPath(new URL("../src/views", import.meta.url)),
  },
})
process.env.MEDUSA_INTERNAL_URL ??= "http://localhost:9000"
const { CART_LINE_ITEM_FIELDS, DEFAULT_CART_FIELDS } = jiti(
  "../src/lib/data/cart-fields.ts",
)
const { CHECKOUT_CART_FIELDS } = jiti("../src/views/checkout/services/index.ts")
const { isCartQuoteConflictPayload } = jiti("../src/lib/api/services/carts.ts")
const { convertToLocale } = jiti("../src/lib/util/money.ts")
const { queryKeys } = jiti("../src/queries/keys.ts")
const { advanceSessionCacheEpoch, getSessionCacheEpoch } = jiti(
  "../src/queries/session-cache.ts",
)
const {
  getCheckoutLineItemPreTaxPrices,
  hasCheckoutLineItemPricingFields,
  validateCheckoutQuote,
} = jiti("../src/views/checkout/utils/line-item-pricing.ts")
const { applyRefreshCartPricingCacheUpdate } = jiti("../src/queries/cart-cache.ts")
const { resolveCheckoutQuoteConflict } = jiti(
  "../src/views/checkout/utils/quote-conflict.ts",
)

const { saveCheckoutQuantityEdits } = jiti("../src/views/checkout/utils/quantity-edits.ts")

test("computes pre-tax unit and line prices for tax-exclusive line with qty > 1, tax, and discount", () => {
  // 3 * 100,000 Rial = 300,000 Rial pre-tax; 75,000 Rial pre-tax discount; 9% VAT => 20,250 Rial tax; 245,250 Rial total
  const item = {
    quantity: 3,
    unit_price: 100_000,
    subtotal: 300_000,
    original_subtotal: 300_000,
    total: 245_250,
    original_total: 327_000,
    tax_total: 20_250,
    original_tax_total: 27_000,
    discount_total: 81_750,
    discount_tax_total: 6_750,
  }

  const prices = getCheckoutLineItemPreTaxPrices(item)

  assert.equal(prices.originalUnitPrice, 100_000)
  assert.equal(prices.currentUnitPrice, 75_000)
  assert.equal(prices.originalLineTotal, 300_000)
  assert.equal(prices.currentLineTotal, 225_000)
  assert.equal(prices.hasReducedPrice, true)

  assert.equal(
    convertToLocale({ amount: prices.originalUnitPrice, currency_code: "irr" }),
    "۱۰٬۰۰۰ تومان",
  )
  assert.equal(
    convertToLocale({ amount: prices.currentUnitPrice, currency_code: "irr" }),
    "۷٬۵۰۰ تومان",
  )
  assert.equal(
    convertToLocale({ amount: prices.originalLineTotal, currency_code: "irr" }),
    "۳۰٬۰۰۰ تومان",
  )
  assert.equal(
    convertToLocale({ amount: prices.currentLineTotal, currency_code: "irr" }),
    "۲۲٬۵۰۰ تومان",
  )
})

test("computes pre-tax unit and line prices for tax-inclusive line with qty > 1, tax, and discount", () => {
  // 2 * 110,000 Rial tax-inclusive (10% tax) => 200,000 Rial pre-tax subtotal
  // 44,000 Rial tax-inclusive discount => 40,000 Rial pre-tax discount + 4,000 Rial discount tax
  const item = {
    quantity: 2,
    unit_price: 110_000,
    subtotal: 200_000,
    original_subtotal: 200_000,
    total: 176_000,
    original_total: 220_000,
    tax_total: 16_000,
    original_tax_total: 20_000,
    discount_total: 44_000,
    discount_tax_total: 4_000,
  }

  const prices = getCheckoutLineItemPreTaxPrices(item)

  assert.equal(prices.originalUnitPrice, 100_000)
  assert.equal(prices.currentUnitPrice, 80_000)
  assert.equal(prices.originalLineTotal, 200_000)
  assert.equal(prices.currentLineTotal, 160_000)
  assert.equal(prices.hasReducedPrice, true)
})

test("avoids false discount triggers from floating-point rounding on non-discounted tax-inclusive lines", () => {
  // 3 * 100,000 Rial tax-inclusive with 9% VAT (100000 * 3 / 1.09)
  const item = {
    quantity: 3,
    unit_price: 100_000,
    subtotal: 275_229.3577981651,
    original_subtotal: 275_229.3577981651,
    total: 300_000,
    original_total: 300_000,
    tax_total: 24_770.642201834864,
    original_tax_total: 24_770.642201834864,
    discount_total: 0,
    discount_tax_total: 0,
  }

  const prices = getCheckoutLineItemPreTaxPrices(item)

  assert.equal(prices.hasReducedPrice, false)
  assert.equal(prices.currentLineTotal, item.original_subtotal)
  assert.equal(prices.currentUnitPrice, item.original_subtotal / 3)
})

test("falls back cleanly when only total and tax_total are available", () => {
  const item = {
    quantity: 2,
    unit_price: 55_000,
    original_subtotal: 100_000,
    total: 88_000,
    tax_total: 8_000,
  }

  const prices = getCheckoutLineItemPreTaxPrices(item)

  assert.equal(prices.originalUnitPrice, 50_000)
  assert.equal(prices.currentUnitPrice, 40_000)
  assert.equal(prices.originalLineTotal, 100_000)
  assert.equal(prices.currentLineTotal, 80_000)
  assert.equal(prices.hasReducedPrice, true)
})

test("scopes pre-tax and discount line item fields to checkout without adding them to shared cart fields", () => {
  const checkoutOnlyFields = [
    "items.subtotal",
    "items.original_subtotal",
    "items.tax_total",
    "items.original_tax_total",
    "items.discount_total",
    "items.discount_tax_total",
  ]

  for (const field of checkoutOnlyFields) {
    assert.doesNotMatch(CART_LINE_ITEM_FIELDS, new RegExp(`\\b${field}\\b`))
    assert.doesNotMatch(DEFAULT_CART_FIELDS, new RegExp(`\\b${field}\\b`))
    assert.match(CHECKOUT_CART_FIELDS, new RegExp(`\\+${field}\\b`))
  }

  assert.doesNotMatch(CART_LINE_ITEM_FIELDS, /discount_subtotal/)
  assert.doesNotMatch(CHECKOUT_CART_FIELDS, /discount_subtotal/)

  for (const filePath of [
    "../src/views/checkout/components/account-checkout-client.tsx",
    "../src/views/checkout/components/two-step-checkout.tsx",
  ]) {
    const source = readFileSync(new URL(filePath, import.meta.url), "utf8")
    assert.match(source, /useCheckoutCartQuery\(CHECKOUT_CART_FIELDS\)/)
    assert.doesNotMatch(source, /useCurrentCartQuery\(/)
  }

  const twoStepCheckoutSource = readFileSync(
    new URL("../src/views/checkout/components/two-step-checkout.tsx", import.meta.url),
    "utf8",
  )
  assert.match(twoStepCheckoutSource, /resolveCheckoutQuoteConflict/)
  const quoteChangedBlock = twoStepCheckoutSource.slice(
    twoStepCheckoutSource.indexOf('outcome.kind === "quote_changed"'),
    twoStepCheckoutSource.indexOf("onError:"),
  )
  assert.ok(quoteChangedBlock.length > 0)
  assert.doesNotMatch(quoteChangedBlock, /paymentMutation\.mutate/)
})

test("hasCheckoutLineItemPricingFields verifies all six checkout pricing fields", () => {
  assert.equal(
    hasCheckoutLineItemPricingFields({
      items: [
        {
          subtotal: 300_000,
          original_subtotal: 300_000,
          tax_total: 20_250,
          original_tax_total: 27_000,
          discount_total: 81_750,
          discount_tax_total: 6_750,
        },
      ],
    }),
    true,
  )

  assert.equal(
    hasCheckoutLineItemPricingFields({
      items: [
        {
          subtotal: 300_000,
          original_subtotal: 300_000,
          tax_total: 20_250,
          original_tax_total: 27_000,
          discount_total: 81_750,
        },
      ],
    }),
    false,
  )
})

test("resolveCheckoutQuoteConflict preserves discounted pre-tax unit and line amounts when conflict cart includes checkout fields", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000 } },
  })
  const sessionEpoch = getSessionCacheEpoch(queryClient)
  const conflictCart = {
    id: "cart_01",
    currency_code: "irr",
    total: 245_250,
    items: [
      {
        id: "line_01",
        quantity: 3,
        unit_price: 100_000,
        subtotal: 300_000,
        original_subtotal: 300_000,
        total: 245_250,
        original_total: 327_000,
        tax_total: 20_250,
        original_tax_total: 27_000,
        discount_total: 81_750,
        discount_tax_total: 6_750,
      },
    ],
  }

  let refreshCalls = 0
  const resolution = await resolveCheckoutQuoteConflict({
    queryClient,
    sessionEpoch,
    submittedTotal: 327_000,
    conflict: {
      type: "conflict",
      code: "cart_price_changed",
      message: "changed",
      cart: conflictCart,
      quote_revision: "cqv1_conflict_full",
      previous_total: 327_000,
      current_total: 245_250,
      currency_code: "irr",
    },
    refreshCheckoutQuote: async () => {
      refreshCalls += 1
      throw new Error("should not refresh when conflict cart is complete")
    },
  })

  assert.equal(refreshCalls, 0)
  assert.deepEqual(resolution, {
    status: "resolved",
    quote: { cart: conflictCart, quoteRevision: "cqv1_conflict_full" },
    previousAmount: 327_000,
    currentAmount: 245_250,
    currencyCode: "irr",
  })

  const cachedCheckoutCart = queryClient.getQueryData(queryKeys.carts.checkout)
  assert.deepEqual(cachedCheckoutCart, conflictCart)
  assert.deepEqual(queryClient.getQueryData(queryKeys.carts.current), conflictCart)

  const prices = getCheckoutLineItemPreTaxPrices(cachedCheckoutCart.items[0])
  assert.equal(prices.originalUnitPrice, 100_000)
  assert.equal(prices.currentUnitPrice, 75_000)
  assert.equal(prices.originalLineTotal, 300_000)
  assert.equal(prices.currentLineTotal, 225_000)
  assert.equal(prices.hasReducedPrice, true)
})

test("resolveCheckoutQuoteConflict refreshes checkout cart and quote_revision consistently when conflict cart lacks pricing fields", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000 } },
  })
  const sessionEpoch = getSessionCacheEpoch(queryClient)
  const previousCheckoutCart = {
    id: "cart_01",
    currency_code: "irr",
    total: 327_000,
    items: [
      {
        id: "line_01",
        quantity: 3,
        unit_price: 100_000,
        subtotal: 300_000,
        original_subtotal: 300_000,
        total: 327_000,
        original_total: 327_000,
        tax_total: 27_000,
        original_tax_total: 27_000,
        discount_total: 0,
        discount_tax_total: 0,
      },
    ],
  }
  queryClient.setQueryData(queryKeys.carts.checkout, previousCheckoutCart)

  const incompleteConflictCart = {
    id: "cart_01",
    currency_code: "irr",
    total: 245_250,
    items: [
      {
        id: "line_01",
        quantity: 3,
        unit_price: 100_000,
        total: 245_250,
      },
    ],
  }
  const refreshedCheckoutCart = {
    id: "cart_01",
    currency_code: "irr",
    total: 264_000,
    items: [
      {
        id: "line_01",
        quantity: 3,
        unit_price: 110_000,
        subtotal: 330_000,
        original_subtotal: 330_000,
        total: 264_000,
        original_total: 363_000,
        tax_total: 24_000,
        original_tax_total: 33_000,
        discount_total: 99_000,
        discount_tax_total: 9_000,
      },
    ],
  }

  const resolution = await resolveCheckoutQuoteConflict({
    queryClient,
    sessionEpoch,
    submittedTotal: 327_000,
    conflict: {
      type: "conflict",
      code: "cart_price_changed",
      message: "changed",
      cart: incompleteConflictCart,
      quote_revision: "cqv1_stale_409",
      previous_total: 327_000,
      current_total: 245_250,
      currency_code: "irr",
    },
    refreshCheckoutQuote: async () => ({
      ok: true,
      cart: refreshedCheckoutCart,
      quote_revision: "cqv1_refreshed_snapshot",
      price_changed: true,
    }),
  })

  assert.deepEqual(resolution, {
    status: "resolved",
    quote: { cart: refreshedCheckoutCart, quoteRevision: "cqv1_refreshed_snapshot" },
    previousAmount: 327_000,
    currentAmount: 264_000,
    currencyCode: "irr",
  })
  assert.deepEqual(
    queryClient.getQueryData(queryKeys.carts.checkout),
    refreshedCheckoutCart,
  )
  assert.deepEqual(
    queryClient.getQueryData(queryKeys.carts.current),
    refreshedCheckoutCart,
  )
})

test("resolveCheckoutQuoteConflict enters retry_required without polluting checkout cache when recovery refresh fails", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000 } },
  })
  const sessionEpoch = getSessionCacheEpoch(queryClient)
  const previousCheckoutCart = {
    id: "cart_01",
    currency_code: "irr",
    total: 300_000,
    items: [
      {
        id: "line_01",
        quantity: 3,
        unit_price: 100_000,
        subtotal: 300_000,
        original_subtotal: 300_000,
        tax_total: 0,
        original_tax_total: 0,
        discount_total: 0,
        discount_tax_total: 0,
      },
    ],
  }
  queryClient.setQueryData(queryKeys.carts.checkout, previousCheckoutCart)

  const incompleteConflictCart = {
    id: "cart_01",
    currency_code: "irr",
    total: 225_000,
    items: [{ id: "line_01", quantity: 3, unit_price: 100_000, total: 225_000 }],
  }

  const failedResult = await resolveCheckoutQuoteConflict({
    queryClient,
    sessionEpoch,
    submittedTotal: 300_000,
    conflict: {
      type: "conflict",
      code: "cart_price_changed",
      message: "changed",
      cart: incompleteConflictCart,
      quote_revision: "cqv1_incomplete",
      previous_total: 300_000,
      current_total: 225_000,
      currency_code: "irr",
    },
    refreshCheckoutQuote: async () => ({
      ok: false,
      status: 503,
      message: "temporary refresh error",
    }),
  })

  assert.deepEqual(failedResult, {
    status: "retry_required",
  })
  assert.deepEqual(
    queryClient.getQueryData(queryKeys.carts.checkout),
    previousCheckoutCart,
  )

  advanceSessionCacheEpoch(queryClient)
  const staleResult = await resolveCheckoutQuoteConflict({
    queryClient,
    sessionEpoch,
    submittedTotal: 300_000,
    conflict: {
      type: "conflict",
      code: "cart_price_changed",
      message: "changed",
      cart: incompleteConflictCart,
      quote_revision: "cqv1_incomplete",
      previous_total: 300_000,
      current_total: 225_000,
      currency_code: "irr",
    },
    refreshCheckoutQuote: async () => {
      throw new Error("should not run after session change")
    },
  })
  assert.deepEqual(staleResult, { status: "discarded" })
})

const makeQuote = (amount, revision) => ({
  ok: true,
  quote_revision: revision,
  price_changed: true,
  cart: {
    id: "cart_01",
    currency_code: "irr",
    total: amount,
    items: [{
      subtotal: amount,
      original_subtotal: amount,
      tax_total: 0,
      original_tax_total: 0,
      discount_total: 0,
      discount_tax_total: 0,
    }],
  },
})

test("incomplete HTTP 200 and empty revisions cannot replace a checkout quote", async () => {
  const queryClient = new QueryClient()
  const sessionEpoch = getSessionCacheEpoch(queryClient)
  const previous = makeQuote(10_000, "previous")
  const retry = makeQuote(12_000, "retry")
  const incomplete = makeQuote(11_000, "incomplete")
  delete incomplete.cart.items[0].original_tax_total
  const apply = (result) => applyRefreshCartPricingCacheUpdate({
    queryClient, sessionEpoch, result, fields: CHECKOUT_CART_FIELDS,
  })

  await apply(previous)
  for (const result of [incomplete, makeQuote(11_000, "  "), { quote_revision: "missing-cart" }]) {
    assert.equal(validateCheckoutQuote(result), null)
    await apply({ ...result, ok: true })
    assert.deepEqual(queryClient.getQueryData(queryKeys.carts.checkout), previous.cart)
    assert.deepEqual(queryClient.getQueryData(queryKeys.carts.current), previous.cart)
  }
  await apply(retry)
  assert.deepEqual(validateCheckoutQuote(retry), { cart: retry.cart, quoteRevision: "retry" })
  assert.deepEqual(queryClient.getQueryData(queryKeys.carts.checkout), retry.cart)
})

test("a superseded refresh and a prior-session refresh cannot overwrite the checkout cache", async () => {
  const queryClient = new QueryClient()
  const firstEpoch = getSessionCacheEpoch(queryClient)
  let request = 0
  const begin = (sessionEpoch) => {
    const id = ++request
    return (result) => applyRefreshCartPricingCacheUpdate({
      queryClient, sessionEpoch, result, fields: CHECKOUT_CART_FIELDS,
      isCurrentRequest: () => id === request,
    })
  }
  const first = begin(firstEpoch)
  const second = begin(firstEpoch)
  const latest = makeQuote(15_000, "latest")
  await second(latest)
  await first(makeQuote(11_000, "superseded"))
  assert.deepEqual(queryClient.getQueryData(queryKeys.carts.checkout), latest.cart)

  const oldSession = begin(firstEpoch)
  advanceSessionCacheEpoch(queryClient)
  const current = makeQuote(20_000, "current-session")
  queryClient.setQueryData(queryKeys.carts.checkout, current.cart)
  queryClient.setQueryData(queryKeys.carts.current, current.cart)
  await oldSession(makeQuote(11_000, "prior-session"))
  assert.deepEqual(queryClient.getQueryData(queryKeys.carts.checkout), current.cart)
  assert.deepEqual(queryClient.getQueryData(queryKeys.carts.current), current.cart)
})

test("an incomplete 409 recovery requires Retry and stale recoveries are discarded", async () => {
  const queryClient = new QueryClient()
  const sessionEpoch = getSessionCacheEpoch(queryClient)
  const latest = makeQuote(16_000, "latest")
  queryClient.setQueryData(queryKeys.carts.checkout, latest.cart)
  const incomplete = makeQuote(11_000, "incomplete")
  delete incomplete.cart.items[0].discount_tax_total
  const params = {
    queryClient,
    sessionEpoch,
    conflict: {
      code: "cart_price_changed",
      cart: incomplete.cart,
      previous_total: 10_000,
      current_total: 11_000,
    },
    submittedTotal: 10_000,
  }

  assert.equal(isCartQuoteConflictPayload(params.conflict), true)
  assert.deepEqual(await resolveCheckoutQuoteConflict({
    ...params, refreshCheckoutQuote: async () => incomplete,
  }), { status: "retry_required" })

  for (const supersede of ["newer request", "new session"]) {
    let resolveRefresh
    let isCurrent = true
    const pending = resolveCheckoutQuoteConflict({
      ...params,
      isCurrentRequest: () => isCurrent,
      refreshCheckoutQuote: () => new Promise(resolve => { resolveRefresh = resolve }),
    })
    if (supersede === "newer request") {
      isCurrent = false
    } else {
      advanceSessionCacheEpoch(queryClient)
    }
    resolveRefresh(makeQuote(11_000, "stale-recovery"))
    assert.deepEqual(await pending, { status: "discarded" })
    assert.deepEqual(queryClient.getQueryData(queryKeys.carts.checkout), latest.cart)
  }
})

test("Retry saves the retained quantity before repricing, even after repeated failures", async () => {
  const draft = { quantity: 3 }
  let drafts = { line_01: draft }
  let savedQuantity = 1
  let acceptedQuote = null
  let finishRefresh
  const calls = []
  const attempt = (saveFails) => saveCheckoutQuantityEdits({
    getDrafts: () => drafts,
    isCurrent: () => true,
    save: async (lineId, quantity) => {
      calls.push(["save", lineId, quantity])
      if (saveFails) throw new Error("quantity update failed")
      savedQuantity = quantity
    },
    setDrafts: (next) => { drafts = next },
    refreshQuote: async () => {
      calls.push(["refresh", savedQuantity])
      acceptedQuote = validateCheckoutQuote(await new Promise((resolve) => {
        finishRefresh = resolve
      }))
    },
  })

  for (let failure = 0; failure < 2; failure++) {
    assert.equal(await attempt(true), "failed")
    assert.equal(drafts.line_01, draft)
    assert.equal(acceptedQuote, null)
  }

  const retry = attempt(false)
  await Promise.resolve()
  assert.deepEqual(calls, [
    ["save", "line_01", 3],
    ["save", "line_01", 3],
    ["save", "line_01", 3],
    ["refresh", 3],
  ])
  assert.deepEqual(drafts, {})
  assert.equal(acceptedQuote, null)

  const incomplete = makeQuote(12_000, "incomplete")
  delete incomplete.cart.items[0].original_tax_total
  finishRefresh(incomplete)
  await retry
  assert.equal(acceptedQuote, null)

  const quoteOnlyRetry = attempt(false)
  assert.deepEqual(calls.slice(4), [["refresh", 3]])
  const complete = makeQuote(13_000, "saved")
  complete.cart.items[0].quantity = savedQuantity
  finishRefresh(complete)
  await quoteOnlyRetry
  assert.deepEqual(acceptedQuote, { cart: complete.cart, quoteRevision: "saved" })
})

test("a late save cannot clear a newer draft or reprice an old session", async () => {
  for (const sessionChanged of [false, true]) {
    let drafts = { line_01: { quantity: 2 } }
    let isCurrent = true
    let finishSave
    const calls = []
    const attempt = () => saveCheckoutQuantityEdits({
      getDrafts: () => drafts,
      isCurrent: () => isCurrent,
      save: (_lineId, quantity) => {
        calls.push(quantity)
        return quantity === 2 ? new Promise((resolve) => { finishSave = resolve }) : Promise.resolve()
      },
      setDrafts: (next) => { drafts = next },
      refreshQuote: async () => { calls.push("refresh") },
    })

    const olderSave = attempt()
    const newerDraft = { quantity: 3 }
    drafts = { line_01: newerDraft }
    isCurrent = !sessionChanged
    finishSave()
    await olderSave

    assert.equal(drafts.line_01, newerDraft)
    assert.deepEqual(calls, [2])
    if (!sessionChanged) {
      await attempt()
      assert.deepEqual(drafts, {})
      assert.deepEqual(calls, [2, 3, "refresh"])
    }
  }
})

test("complete quotes containing a removed line cannot overwrite either cart cache", async () => {
  const queryClient = new QueryClient()
  const sessionEpoch = getSessionCacheEpoch(queryClient)
  const checkoutQuoteScope = { cartId: "cart_01", removedLineIds: new Set(["removed"]) }
  const lastGood = makeQuote(10_000, "last-good")
  lastGood.cart.items[0].id = "remaining"
  const invalid = makeQuote(15_000, "invalid")
  invalid.cart.items = [...lastGood.cart.items, { ...invalid.cart.items[0], id: "removed" }]
  const retry = makeQuote(12_000, "retry")
  retry.cart.items[0].id = "remaining"
  const cacheKeys = [queryKeys.carts.current, queryKeys.carts.checkout]
  for (const key of cacheKeys) queryClient.setQueryData(key, lastGood.cart)
  const assertCaches = (expected) => {
    for (const key of cacheKeys) assert.deepEqual(queryClient.getQueryData(key), expected.cart)
  }
  const apply = (result) => applyRefreshCartPricingCacheUpdate({
    queryClient, sessionEpoch, result, fields: CHECKOUT_CART_FIELDS, checkoutQuoteScope,
  })

  assert.ok(validateCheckoutQuote(invalid), "Invalid fixture must have complete pricing and revision")
  assert.equal(validateCheckoutQuote(invalid, checkoutQuoteScope), null)
  await apply(invalid)
  assertCaches(lastGood)

  for (const conflictQuote of [invalid, { ...invalid, quote_revision: undefined }]) {
    const resolution = await resolveCheckoutQuoteConflict({
      queryClient,
      sessionEpoch,
      checkoutQuoteScope,
      conflict: {
        ...conflictQuote,
        code: "cart_price_changed",
        previous_total: 10_000,
        current_total: 15_000,
        currency_code: "irr",
      },
      submittedTotal: 10_000,
      refreshCheckoutQuote: async () => invalid,
    })
    assert.deepEqual(resolution, { status: "retry_required" })
    assertCaches(lastGood)
  }

  await apply(retry)
  assertCaches(retry)
  assert.equal(validateCheckoutQuote(retry, checkoutQuoteScope)?.quoteRevision, "retry")
})

test("clears cart query caches when 409 recovery refresh returns cleared: true without publishing a quote", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000 } },
  })
  const sessionEpoch = getSessionCacheEpoch(queryClient)
  const seededQuote = makeQuote(25_000, "seeded")
  queryClient.setQueryData(queryKeys.carts.current, seededQuote.cart)
  queryClient.setQueryData(queryKeys.carts.checkout, seededQuote.cart)
  queryClient.setQueryData(queryKeys.carts.shippingOptions("cart_01"), [{ id: "so_01" }])

  const incompleteConflictCart = {
    id: "cart_01",
    currency_code: "irr",
    total: 30_000,
    items: [{ id: "line_01", quantity: 1, unit_price: 30_000, total: 30_000 }],
  }
  const clearedResponse = {
    ok: false,
    status: 409,
    code: "cart_completed",
    message: "cart completed",
    cleared: true,
  }

  assert.equal(validateCheckoutQuote(clearedResponse), null)
  const resolution = await resolveCheckoutQuoteConflict({
    queryClient,
    sessionEpoch,
    submittedTotal: 25_000,
    conflict: {
      type: "conflict",
      code: "cart_price_changed",
      message: "changed",
      cart: incompleteConflictCart,
      quote_revision: "cqv1_incomplete",
      previous_total: 25_000,
      current_total: 30_000,
      currency_code: "irr",
    },
    refreshCheckoutQuote: async () => clearedResponse,
  })

  assert.deepEqual(resolution, { status: "retry_required" })
  assert.equal("quote" in resolution, false)
  assert.equal(queryClient.getQueryData(queryKeys.carts.current), null)
  assert.equal(queryClient.getQueryData(queryKeys.carts.checkout), undefined)
  assert.equal(queryClient.getQueryState(queryKeys.carts.checkout), undefined)
  assert.equal(queryClient.getQueryData(queryKeys.carts.shippingOptions("cart_01")), undefined)
})

test("discards a cleared 409 recovery response that arrives after the session changes", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000 } },
  })
  const epochA = getSessionCacheEpoch(queryClient)
  const sessionACart = makeQuote(20_000, "session-a").cart
  queryClient.setQueryData(queryKeys.carts.current, sessionACart)
  queryClient.setQueryData(queryKeys.carts.checkout, sessionACart)

  const incompleteConflictCart = {
    id: "cart_01",
    currency_code: "irr",
    total: 25_000,
    items: [{ id: "line_01", quantity: 1, unit_price: 25_000, total: 25_000 }],
  }

  let resolveRefresh
  const pending = resolveCheckoutQuoteConflict({
    queryClient,
    sessionEpoch: epochA,
    submittedTotal: 20_000,
    conflict: {
      type: "conflict",
      code: "cart_price_changed",
      message: "changed",
      cart: incompleteConflictCart,
      quote_revision: "cqv1_incomplete",
      previous_total: 20_000,
      current_total: 25_000,
      currency_code: "irr",
    },
    refreshCheckoutQuote: () =>
      new Promise((resolve) => {
        resolveRefresh = resolve
      }),
  })

  advanceSessionCacheEpoch(queryClient)
  const sessionBCart = { ...makeQuote(40_000, "session-b").cart, id: "cart_session_b" }
  queryClient.setQueryData(queryKeys.carts.current, sessionBCart)
  queryClient.setQueryData(queryKeys.carts.checkout, sessionBCart)

  resolveRefresh({
    ok: false,
    status: 409,
    code: "cart_completed",
    message: "cleared",
    cleared: true,
  })

  assert.deepEqual(await pending, { status: "discarded" })
  assert.deepEqual(queryClient.getQueryData(queryKeys.carts.current), sessionBCart)
  assert.deepEqual(queryClient.getQueryData(queryKeys.carts.checkout), sessionBCart)
})
