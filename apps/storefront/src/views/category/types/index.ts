import type { HttpTypes } from "@medusajs/types"
import type { SortOptions } from "@views/category/components/refinement-list/sort-products"

export type CategoryTemplateProps = {
  category?: HttpTypes.StoreProductCategory
  categories: HttpTypes.StoreProductCategory[]
  sortBy?: SortOptions
  selectedCategoryHandle?: string
  countryCode: string
  isCrawler: boolean
}


export type CategoryProductCardProps = {
  product: HttpTypes.StoreProduct
}

export type CategoryProductGridProps = {
  categoryId?: string
  regionId: string
  sortBy: SortOptions
  emptyMessage?: string
  isCrawler: boolean
}

export type CategorySidebarProps = {
  categories: HttpTypes.StoreProductCategory[]
  currentCategoryHandle?: string
  selectedCategoryHandle?: string
  sortBy: SortOptions
}

export type CategoryNodeProps = {
  category: HttpTypes.StoreProductCategory
  depth?: number
  rootHandle: string
  selectedCategoryHandle?: string
  currentCategoryHandle?: string
}

export type ProductRowProps = {
  columns: number
  products: HttpTypes.StoreProduct[]
}
