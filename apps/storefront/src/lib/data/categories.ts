import { HttpTypes } from "@medusajs/types"
import { categoryService } from "@lib/api/services/categories"

export const listCategories = async (query?: Record<string, unknown>) => {
  const limit = query?.limit || 100

  return categoryService
    .list({
      fields:
        "*category_children, *products, *parent_category, *parent_category.parent_category",
      limit,
      ...query,
    })
    .then(({ product_categories }) => product_categories)
}

export const getCategoryByHandle = async (categoryHandle: string[]) => {
  const handle = `${categoryHandle.join("/")}`

  return categoryService
    .list({
      fields: "*category_children, *products",
      handle,
    })
    .then(({ product_categories }) => product_categories[0])
}

export type StoreProductCategory = HttpTypes.StoreProductCategory
