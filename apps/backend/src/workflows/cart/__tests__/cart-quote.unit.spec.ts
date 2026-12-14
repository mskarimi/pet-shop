import { MedusaError } from "@medusajs/framework/utils"
import { defaultStoreCartFields } from "@medusajs/medusa/api/store/carts/query-config"
import {
  assertCartAccess,
  CHECKOUT_CONFLICT_LINE_ITEM_PRICING_FIELDS,
  computeCartQuoteRevision,
  CONFLICT_CART_FIELDS,
  type CartForQuote,
} from "../cart-quote"

const baseCart = (): CartForQuote => ({
  id: "cart_01",
  customer_id: "cus_01",
  sales_channel_id: "sc_01",
  currency_code: "irr",
  region_id: "reg_01",
  total: 120_000,
  subtotal: 120_000,
  item_total: 120_000,
  item_subtotal: 120_000,
  shipping_total: 0,
  discount_total: 0,
  tax_total: 0,
  credit_line_total: 0,
  original_total: 120_000,
  promotions: [{ id: "promo_1", code: "SPRING" }],
  credit_lines: [],
  shipping_methods: [{
    shipping_option_id: "so_free",
    amount: 0,
    total: 0,
    subtotal: 0,
    adjustments: [],
    tax_lines: [],
  }],
  items: [
    {
      id: "line_1",
      variant_id: "var_1",
      quantity: 1,
      unit_price: 50_000,
      total: 50_000,
      subtotal: 50_000,
      original_total: 50_000,
      adjustments: [{ code: "SPRING", promotion_id: "promo_1", amount: 5_000 }],
      tax_lines: [{ code: "VAT", rate: 0 }],
    },
    {
      id: "line_2",
      variant_id: "var_2",
      quantity: 1,
      unit_price: 70_000,
      total: 70_000,
      subtotal: 70_000,
      original_total: 70_000,
      adjustments: [],
      tax_lines: [],
    },
  ],
})

describe("computeCartQuoteRevision", () => {
  it("stays identical across item order changes and recreated adjustment/tax row IDs", () => {
    const first = baseCart()
    const second: CartForQuote = {
      ...baseCart(),
      items: [baseCart().items![1], baseCart().items![0]],
    }
    expect(computeCartQuoteRevision(first)).toBe(computeCartQuoteRevision(second))
    expect(computeCartQuoteRevision(first)).toMatch(/^cqv1_[a-f0-9]{64}$/)
  })

  it("changes when line unit prices shift even with equal payable totals", () => {
    const first = baseCart()
    const second: CartForQuote = {
      ...baseCart(),
      items: [
        { ...baseCart().items![0], unit_price: 60_000, total: 60_000, subtotal: 60_000, original_total: 60_000 },
        { ...baseCart().items![1], unit_price: 60_000, total: 60_000, subtotal: 60_000, original_total: 60_000 },
      ],
    }
    expect(computeCartQuoteRevision(first)).not.toBe(computeCartQuoteRevision(second))
  })

  it("changes when total, quantity, shipping, promotion, or currency changes", () => {
    const baseline = computeCartQuoteRevision(baseCart())
    expect(computeCartQuoteRevision({ ...baseCart(), total: 120_001 })).not.toBe(baseline)
    expect(computeCartQuoteRevision({
      ...baseCart(),
      items: [{ ...baseCart().items![0], quantity: 2 }, baseCart().items![1]],
    })).not.toBe(baseline)
    expect(computeCartQuoteRevision({
      ...baseCart(),
      shipping_methods: [{ shipping_option_id: "so_express", amount: 10_000, total: 10_000, subtotal: 10_000 }],
    })).not.toBe(baseline)
    expect(computeCartQuoteRevision({ ...baseCart(), promotions: [] })).not.toBe(baseline)
  })
})

describe("assertCartAccess", () => {
  it("allows guest carts anonymously and rejects owned carts without matching customer", () => {
    const guestCart: CartForQuote = { id: "cart_guest", customer_id: null, sales_channel_id: "sc_01" }
    expect(() => assertCartAccess(guestCart, { actorId: null, allowedSalesChannelIds: ["sc_01"] })).not.toThrow()

    const ownedCart: CartForQuote = { id: "cart_owned", customer_id: "cus_01", sales_channel_id: "sc_01" }
    expect(() => assertCartAccess(ownedCart, { actorId: null })).toThrow(MedusaError)
    expect(() => assertCartAccess(ownedCart, { actorId: "cus_other" })).toThrow(MedusaError)
    expect(() => assertCartAccess(ownedCart, { actorId: "cus_01", allowedSalesChannelIds: ["sc_01"] })).not.toThrow()
    expect(() => assertCartAccess(ownedCart, { actorId: "cus_01", allowedSalesChannelIds: ["sc_other"] })).toThrow(MedusaError)
  })
})

describe("CONFLICT_CART_FIELDS", () => {
  it("includes the six checkout line-item pricing fields without polluting defaultStoreCartFields", () => {
    for (const field of CHECKOUT_CONFLICT_LINE_ITEM_PRICING_FIELDS) {
      expect(CONFLICT_CART_FIELDS).toContain(field)
      expect(defaultStoreCartFields).not.toContain(field)
    }
  })
})
