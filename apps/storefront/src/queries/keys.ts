import { HttpTypes } from "@medusajs/types"
import type { SortOptions } from "types/category-sort"

export const queryKeys = {
  blog: {
    homepage: ["blog", "homepage"] as const,
    listing: (page: number) => ["blog", "listing", page] as const,
    category: (slug: string, page: number) =>
      ["blog", "category", slug, page] as const,
    article: (slug: string) => ["blog", "article", slug] as const,
  },
  regions: {
    all: ["regions"] as const,
    detail: (id: string) => ["regions", id] as const,
    iran: ["regions", "iran"] as const,
  },
  locations: {
    provinces: ["locations", "provinces"] as const,
    cities: (provinceCode?: string) =>
      ["locations", "provinces", provinceCode, "cities"] as const,
  },
  products: {
    all: ["products"] as const,
    homeNewest: (regionId: string) =>
      ["products", "home", "newest", regionId] as const,
    list: (params?: HttpTypes.StoreProductListParams & HttpTypes.FindParams) =>
      ["products", "list", params] as const,
    detail: (handle: string, regionId?: string) =>
      ["products", "detail", handle, regionId] as const,
    variantByOptions: (
      productId: string,
      options: Record<string, string | undefined>,
    ) => ["products", "variant-by-options", productId, options] as const,
    categoryListing: (params: {
      categoryId?: string
      regionId: string
      sortBy: SortOptions
    }) => ["products", "category-listing", params] as const,
    related: (productId: string, regionId?: string) =>
      ["products", "related", productId, regionId] as const,
  },
  categories: {
    all: ["categories"] as const,
    home: ["categories", "home"] as const,
    hierarchy: ["categories", "hierarchy"] as const,
    list: (params?: Record<string, unknown>) =>
      ["categories", "list", params] as const,
    handle: (handle: string[]) =>
      ["categories", "handle", handle.join("/")] as const,
  },
  carts: {
    all: ["carts"] as const,
    current: ["carts", "current"] as const,
    checkout: ["carts", "checkout"] as const,
    shippingOptions: (cartId?: string) =>
      ["carts", cartId, "shipping-options"] as const,
  },
  customers: {
    all: ["customers"] as const,
    me: ["customers", "me"] as const,
  },
  wallet: {
    all: ["wallet"] as const,
    storeCreditAccounts: ["wallet", "store-credit-accounts"] as const,
    me: ["wallet", "me"] as const,
    transactionsAll: ["wallet", "transactions"] as const,
    transactions: (params?: { limit?: number; offset?: number }) =>
      ["wallet", "transactions", params] as const,
    topUpsAll: ["wallet", "top-ups"] as const,
    topUps: (params?: { limit?: number; offset?: number }) =>
      ["wallet", "top-ups", params] as const,
    topUp: (id?: string) => ["wallet", "top-up", id] as const,
  },
  orders: {
    cancellationEligibility: (id: string) => ["orders", "cancellation-eligibility", id] as const,
    all: ["orders"] as const,
    list: (params?: Record<string, unknown>) =>
      ["orders", "list", params] as const,
    detail: (id: string) => ["orders", id] as const,
  },
  paymentProviders: {
    list: (regionId: string) => ["payment-providers", regionId] as const,
  },
  paymentResults: {
    all: ["payment-results"] as const,
    detail: (resultId?: string) => ["payment-results", resultId] as const,
  },
  productVariants: {
    detail: (id: string, regionId?: string) =>
      ["product-variants", id, regionId] as const,
  },
} as const

export const sessionQueryKeyGroups = [
  queryKeys.customers.all,
  queryKeys.carts.all,
  queryKeys.orders.all,
  queryKeys.wallet.all,
  queryKeys.paymentResults.all,
] as const
