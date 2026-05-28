import { HttpTypes } from "@medusajs/types"

export const queryKeys = {
  regions: {
    all: ["regions"] as const,
    detail: (id: string) => ["regions", id] as const,
    iran: ["regions", "iran"] as const,
  },
  products: {
    all: ["products"] as const,
    list: (params?: HttpTypes.StoreProductListParams & HttpTypes.FindParams) =>
      ["products", "list", params] as const,
    detail: (handle: string, regionId?: string) =>
      ["products", "detail", handle, regionId] as const,
    related: (productId: string, regionId?: string) =>
      ["products", "related", productId, regionId] as const,
  },
  collections: {
    all: ["collections"] as const,
    list: (params?: Record<string, string>) =>
      ["collections", "list", params] as const,
    handle: (handle: string) => ["collections", "handle", handle] as const,
    detail: (id: string) => ["collections", id] as const,
  },
  categories: {
    all: ["categories"] as const,
    list: (params?: Record<string, unknown>) =>
      ["categories", "list", params] as const,
    handle: (handle: string[]) =>
      ["categories", "handle", handle.join("/")] as const,
  },
  carts: {
    current: ["carts", "current"] as const,
    shippingOptions: (cartId?: string) =>
      ["carts", cartId, "shipping-options"] as const,
  },
  orders: {
    all: ["orders"] as const,
    list: (params?: Record<string, unknown>) =>
      ["orders", "list", params] as const,
    detail: (id: string) => ["orders", id] as const,
  },
  paymentProviders: {
    list: (regionId: string) => ["payment-providers", regionId] as const,
  },
  productVariants: {
    detail: (id: string) => ["product-variants", id] as const,
  },
} as const
