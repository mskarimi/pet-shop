import {
  formatSepAmountOutOfRangeMessage,
  isValidSepAmount,
  narrowSepAmountBounds,
  SEP_AMOUNT_OUT_OF_RANGE_CODE,
  SEP_MAX_AMOUNT_RIAL,
  SEP_MIN_AMOUNT_RIAL,
  sepCheckoutAmountBounds,
  sepCheckoutApiAmountBounds,
} from "../amount-policy"

describe("shared SEP amount policy", () => {
  it("defines the fixed inclusive Rial limits", () => {
    expect(SEP_MIN_AMOUNT_RIAL).toBe(10_000)
    expect(SEP_MAX_AMOUNT_RIAL).toBe(1_000_000_000)
    expect(SEP_AMOUNT_OUT_OF_RANGE_CODE).toBe("sep_amount_out_of_range")
    expect(sepCheckoutAmountBounds()).toEqual({
      minAmount: 10_000,
      maxAmount: 1_000_000_000,
    })
    expect(sepCheckoutApiAmountBounds()).toEqual({
      min_amount: 10_000,
      max_amount: 1_000_000_000,
    })
  })

  it.each([
    [9_999, false],
    [10_000, true],
    [10_001, true],
    [999_999_999, true],
    [1_000_000_000, true],
    [1_000_000_001, false],
    [0, false],
    [-10_000, false],
    [10_000.5, false],
    [Number.NaN, false],
    [Number.POSITIVE_INFINITY, false],
  ])("validates checkout boundary amount %s -> %s", (amount, expected) => {
    expect(isValidSepAmount(amount)).toBe(expected)
  })

  it("allows narrowing bounds within terminal limits without expanding beyond them", () => {
    const narrowed = narrowSepAmountBounds("50000", "250000")
    expect(narrowed).toEqual({ minAmount: 50_000, maxAmount: 250_000 })
    expect(isValidSepAmount(49_999, narrowed)).toBe(false)
    expect(isValidSepAmount(50_000, narrowed)).toBe(true)
    expect(isValidSepAmount(250_000, narrowed)).toBe(true)
    expect(isValidSepAmount(250_001, narrowed)).toBe(false)

    expect(narrowSepAmountBounds("100", "9000000000")).toEqual({
      minAmount: 10_000,
      maxAmount: 1_000_000_000,
    })
    expect(narrowSepAmountBounds("500000", "100000")).toEqual({
      minAmount: 500_000,
      maxAmount: 500_000,
    })
  })

  it("formats Persian Rial range messages for checkout and wallet top-up", () => {
    expect(formatSepAmountOutOfRangeMessage(sepCheckoutAmountBounds(), "checkout")).toContain("10000")
    expect(formatSepAmountOutOfRangeMessage(sepCheckoutAmountBounds(), "checkout")).toContain("1000000000")
    expect(formatSepAmountOutOfRangeMessage({ minAmount: 50_000, maxAmount: 250_000 }, "wallet_top_up")).toContain("50000")
  })
})
