"use client"

import { useQuery } from "@tanstack/react-query"
import { categoryService, CategoryListParams } from "@lib/api/services/categories"

import { queryKeys } from "./keys"

export const useCategoriesQuery = (params?: CategoryListParams) =>
  useQuery({
    queryKey: queryKeys.categories.list(params),
    queryFn: () => categoryService.list(params),
  })
