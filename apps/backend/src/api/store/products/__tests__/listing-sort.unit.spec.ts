import {
  getLowestPurchasableRegionalPrice,
  isVariantPurchasableForRanking,
  resolveProductListOrder,
  sortProductsByEffectivePrice,
  type PriceRankableProduct,
} from "../listing-sort"

describe("store product listing sort helpers", () => {
  describe("resolveProductListOrder", () => {
    it("defaults to newest first with deterministic product id tie-breaker", () => {
      expect(resolveProductListOrder(undefined)).toEqual({
        mode: "graph",
        order: { created_at: "DESC", id: "ASC" },
      })
      expect(resolveProductListOrder("")).toEqual({
        mode: "graph",
        order: { created_at: "DESC", id: "ASC" },
      })
      expect(resolveProductListOrder("-created_at")).toEqual({
        mode: "graph",
        order: { created_at: "DESC", id: "ASC" },
      })
    })

    it("supports ascending created_at and price modes", () => {
      expect(resolveProductListOrder("created_at")).toEqual({
        mode: "graph",
        order: { created_at: "ASC", id: "ASC" },
      })
      expect(resolveProductListOrder("price_asc")).toEqual({
        mode: "price",
        direction: "asc",
      })
      expect(resolveProductListOrder("price_desc")).toEqual({
        mode: "price",
        direction: "desc",
      })
    })

    it("adds id ASC tie-breaker for other sortable fields", () => {
      expect(resolveProductListOrder("title")).toEqual({
        mode: "graph",
        order: { title: "ASC", id: "ASC" },
      })
      expect(resolveProductListOrder("-updated_at")).toEqual({
        mode: "graph",
        order: { updated_at: "DESC", id: "ASC" },
      })
      expect(resolveProductListOrder("-id")).toEqual({
        mode: "graph",
        order: { id: "DESC" },
      })
    })
  })

  describe("purchasable variant price ranking", () => {
    it("ignores cheaper unavailable variants and picks lowest purchasable regional price", () => {
      const product: PriceRankableProduct = {
        id: "prod_01",
        variants: [
          {
            id: "var_oos_cheap",
            manage_inventory: true,
            allow_backorder: false,
            inventory_quantity: 0,
            calculated_price: {
              calculated_amount: 50_000,
              original_amount: 50_000,
              currency_code: "irr",
            },
          },
          {
            id: "var_unpriced",
            manage_inventory: false,
            calculated_price: null,
          },
          {
            id: "var_instock_high",
            manage_inventory: true,
            allow_backorder: false,
            inventory_quantity: 3,
            calculated_price: {
              calculated_amount: 200_000,
              original_amount: 250_000,
              currency_code: "irr",
            },
          },
          {
            id: "var_backorder_mid",
            manage_inventory: true,
            allow_backorder: true,
            inventory_quantity: 0,
            calculated_price: {
              calculated_amount: 120_000,
              original_amount: 120_000,
              currency_code: "irr",
            },
          },
        ],
      }

      expect(isVariantPurchasableForRanking(product.variants![0])).toBe(false)
      expect(isVariantPurchasableForRanking(product.variants![1])).toBe(false)
      expect(isVariantPurchasableForRanking(product.variants![2])).toBe(true)
      expect(isVariantPurchasableForRanking(product.variants![3])).toBe(true)
      expect(getLowestPurchasableRegionalPrice(product)).toBe(120_000)
    })

    it("places products without a priced purchasable variant last in both price directions and breaks ties by id", () => {
      const products: PriceRankableProduct[] = [
        {
          id: "prod_unpriced_b",
          variants: [
            {
              id: "v_u_b",
              manage_inventory: false,
              calculated_price: null,
            },
          ],
        },
        {
          id: "prod_tie_b",
          variants: [
            {
              id: "v_t_b",
              manage_inventory: false,
              calculated_price: {
                calculated_amount: 100_000,
                original_amount: 100_000,
                currency_code: "irr",
              },
            },
          ],
        },
        {
          id: "prod_oos_only_a",
          variants: [
            {
              id: "v_o_a",
              manage_inventory: true,
              allow_backorder: false,
              inventory_quantity: 0,
              calculated_price: {
                calculated_amount: 10_000,
                original_amount: 10_000,
                currency_code: "irr",
              },
            },
          ],
        },
        {
          id: "prod_tie_a",
          variants: [
            {
              id: "v_t_a",
              manage_inventory: true,
              allow_backorder: false,
              inventory_quantity: 2,
              calculated_price: {
                calculated_amount: 100_000,
                original_amount: 120_000,
                currency_code: "irr",
              },
            },
          ],
        },
        {
          id: "prod_high",
          variants: [
            {
              id: "v_high",
              manage_inventory: false,
              calculated_price: {
                calculated_amount: 300_000,
                original_amount: 300_000,
                currency_code: "irr",
              },
            },
          ],
        },
        {
          id: "prod_cheapest_available_with_oos",
          variants: [
            {
              id: "v_oos",
              manage_inventory: true,
              allow_backorder: false,
              inventory_quantity: 0,
              calculated_price: {
                calculated_amount: 5_000,
                original_amount: 5_000,
                currency_code: "irr",
              },
            },
            {
              id: "v_avail",
              manage_inventory: true,
              allow_backorder: false,
              inventory_quantity: 5,
              calculated_price: {
                calculated_amount: 150_000,
                original_amount: 150_000,
                currency_code: "irr",
              },
            },
          ],
        },
      ]

      expect(
        sortProductsByEffectivePrice(products, "asc").map((p) => p.id),
      ).toEqual([
        "prod_tie_a",
        "prod_tie_b",
        "prod_cheapest_available_with_oos",
        "prod_high",
        "prod_oos_only_a",
        "prod_unpriced_b",
      ])

      expect(
        sortProductsByEffectivePrice(products, "desc").map((p) => p.id),
      ).toEqual([
        "prod_high",
        "prod_cheapest_available_with_oos",
        "prod_tie_a",
        "prod_tie_b",
        "prod_oos_only_a",
        "prod_unpriced_b",
      ])
    })
  })
})
