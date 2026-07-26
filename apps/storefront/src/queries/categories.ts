import { queryOptions, useQuery } from "@tanstack/react-query"
import {
  categoryService,
  CategoryListParams,
} from "@lib/api/services/categories"

import { queryKeys } from "./keys"

const CATEGORY_HIERARCHY_PARAMS = {
  fields:
    "*category_children, *products, *parent_category, *parent_category.parent_category",
  limit: 100,
}

export const categoryHierarchyQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.categories.hierarchy,
    queryFn: () =>
      categoryService
        .list(CATEGORY_HIERARCHY_PARAMS)
        .then(({ product_categories }) => product_categories),
  })

export const categoryByHandleQueryOptions = (handle: string) =>
  queryOptions({
    queryKey: queryKeys.categories.handle([handle]),
    queryFn: () =>
      categoryService
        .list({ fields: "*category_children, *products", handle })
        .then(({ product_categories }) => product_categories[0] ?? null),
  })

export const useCategoriesQuery = (params?: CategoryListParams) =>
  useQuery({
    queryKey: queryKeys.categories.list(params),
    queryFn: () => categoryService.list(params),
  })
