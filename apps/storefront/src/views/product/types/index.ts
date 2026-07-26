import { HttpTypes } from "@medusajs/types"

export type ProductViewProps = {
  handle: string
  product: HttpTypes.StoreProduct
  categories: HttpTypes.StoreProductCategory[]
  region: HttpTypes.StoreRegion
  countryCode: string
  images: HttpTypes.StoreProductImage[]
}

export type ProductReview = {
  id: string
  author?: string
  title?: string
  comment: string
  rating?: number
  createdAt?: string
}

export type ProductDetailItem = {
  label: string
  value: string
}

export type ProductReviewSummary = {
  rating?: number
  count?: number
}
