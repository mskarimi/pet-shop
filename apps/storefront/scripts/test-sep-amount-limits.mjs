import assert from "node:assert/strict"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { createJiti } from "jiti"

const jiti = createJiti(import.meta.url, {
  alias: {
    "@lib": fileURLToPath(new URL("../src/lib", import.meta.url)),
  },
})
const {
  evaluateSepCheckoutEligibility,
  resolveCheckoutPaymentSelection,
} = jiti("../src/views/checkout/utils/sep-limits.ts")
const {
  evaluateWalletTopUpAmount,
  getRepresentableTomanBoundsInRial,
  parseWalletTopUpTomanToRial,
} = jiti("../src/views/wallet/utils/top-up-amount.ts")
const { convertToLocale } = jiti("../src/lib/util/money.ts")

const SEP_PROVIDER = {
  id: "pp_sep_sep",
  is_enabled: true,
  min_amount: 10_000,
  max_amount: 1_000_000_000,
}

test("checkout SEP eligibility checks nearest representable Toman values and exact Rial bounds", () => {
  const cases = [
    // Nearest Toman values around min (1,000 Toman = 10,000 Rial)
    { amount: 999 * 10, eligible: false, reason: "below_min" },
    { amount: 9_999, eligible: false, reason: "below_min" },
    { amount: 1_000 * 10, eligible: true, reason: null },
    { amount: 1_001 * 10, eligible: true, reason: null },
    // Nearest Toman values around max (100,000,000 Toman = 1,000,000,000 Rial)
    { amount: 99_999_999 * 10, eligible: true, reason: null },
    { amount: 100_000_000 * 10, eligible: true, reason: null },
    { amount: 1_000_000_001, eligible: false, reason: "above_max" },
    { amount: 100_000_001 * 10, eligible: false, reason: "above_max" },
  ]

  for (const testCase of cases) {
    const result = evaluateSepCheckoutEligibility({
      provider: SEP_PROVIDER,
      isProvidersLoading: false,
      isProvidersError: false,
      payableAmount: testCase.amount,
      isQuoteAvailable: true,
    })
    assert.equal(result.availableInRegion, true)
    assert.equal(result.eligible, testCase.eligible)
    assert.equal(result.reason, testCase.reason)
  }
})

test("checkout disables SEP while quote or bounds are unavailable", () => {
  const loading = evaluateSepCheckoutEligibility({
    provider: SEP_PROVIDER,
    isProvidersLoading: true,
    isProvidersError: false,
    payableAmount: 50_000,
    isQuoteAvailable: true,
  })
  assert.equal(loading.eligible, false)
  assert.equal(loading.reason, "bounds_loading")

  const missingBounds = evaluateSepCheckoutEligibility({
    provider: { id: "pp_sep_sep", is_enabled: true },
    isProvidersLoading: false,
    isProvidersError: false,
    payableAmount: 50_000,
    isQuoteAvailable: true,
  })
  assert.equal(missingBounds.availableInRegion, true)
  assert.equal(missingBounds.eligible, false)
  assert.equal(missingBounds.reason, "bounds_unavailable")

  const quoteUnavailable = evaluateSepCheckoutEligibility({
    provider: SEP_PROVIDER,
    isProvidersLoading: false,
    isProvidersError: false,
    payableAmount: 50_000,
    isQuoteAvailable: false,
  })
  assert.equal(quoteUnavailable.availableInRegion, true)
  assert.equal(quoteUnavailable.eligible, false)
  assert.equal(quoteUnavailable.reason, "quote_unavailable")
})

test("checkout clears selected SEP when quote update makes it ineligible and keeps full wallet above SEP max", () => {
  const clearedToWallet = resolveCheckoutPaymentSelection({
    preferredMethod: "sep",
    sepEligible: false,
    onlineEnabled: false,
    walletEligible: true,
  })
  assert.equal(clearedToWallet.shouldClearPreferred, true)
  assert.deepEqual(clearedToWallet.availableMethods, ["wallet"])
  assert.equal(clearedToWallet.selectedMethod, "wallet")

  const clearedToNone = resolveCheckoutPaymentSelection({
    preferredMethod: "sep",
    sepEligible: false,
    onlineEnabled: false,
    walletEligible: false,
  })
  assert.equal(clearedToNone.shouldClearPreferred, true)
  assert.deepEqual(clearedToNone.availableMethods, [])
  assert.equal(clearedToNone.selectedMethod, null)

  const defaultExcludesSep = resolveCheckoutPaymentSelection({
    preferredMethod: null,
    sepEligible: false,
    onlineEnabled: false,
    walletEligible: true,
  })
  assert.equal(defaultExcludesSep.selectedMethod, "wallet")
})

test("wallet top-up converts Toman once to Rial and enforces nearest representable Toman boundaries", () => {
  const bounds = { minAmount: 10_000, maxAmount: 1_000_000_000 }
  assert.deepEqual(parseWalletTopUpTomanToRial("۱٬۰۰۰"), {
    valid: true,
    reason: null,
    rialAmount: 10_000,
  })

  const cases = [
    { input: "999", canSubmit: false, reason: "below_min", rialAmount: 9_990 },
    { input: "1,000", canSubmit: true, reason: null, rialAmount: 10_000 },
    { input: "1,001", canSubmit: true, reason: null, rialAmount: 10_010 },
    { input: "99,999,999", canSubmit: true, reason: null, rialAmount: 999_999_990 },
    { input: "100,000,000", canSubmit: true, reason: null, rialAmount: 1_000_000_000 },
    { input: "100,000,001", canSubmit: false, reason: "above_max", rialAmount: 1_000_000_010 },
  ]

  for (const testCase of cases) {
    const evalResult = evaluateWalletTopUpAmount(testCase.input, "sep", bounds)
    assert.equal(evalResult.canSubmit, testCase.canSubmit)
    assert.equal(evalResult.reason, testCase.reason)
    assert.equal(evalResult.rialAmount, testCase.rialAmount)
  }

  // Narrowed non-multiple-of-10 Rial bounds representable in integer Toman:
  const narrowed = { minAmount: 10_005, maxAmount: 20_005 }
  assert.deepEqual(getRepresentableTomanBoundsInRial(narrowed), {
    minRial: 10_010,
    maxRial: 20_000,
  })
  assert.equal(evaluateWalletTopUpAmount("1000", "sep", narrowed).canSubmit, false)
  assert.equal(evaluateWalletTopUpAmount("1001", "sep", narrowed).canSubmit, true)
  assert.equal(evaluateWalletTopUpAmount("2000", "sep", narrowed).canSubmit, true)
  assert.equal(evaluateWalletTopUpAmount("2001", "sep", narrowed).canSubmit, false)

  // Missing bounds disable SEP submission
  assert.equal(evaluateWalletTopUpAmount("5000", "sep", null).canSubmit, false)
  assert.equal(evaluateWalletTopUpAmount("5000", "sep", null).reason, "bounds_unavailable")

  // Display conversion uses centralized convertToLocale
  assert.equal(convertToLocale({ amount: 10_000, currency_code: "irr" }), "۱٬۰۰۰ تومان")
})
