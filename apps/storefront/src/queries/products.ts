"use client"

import { useQuery } from "@tanstack/react-query"
import { productService, ProductListParams } from "@services/products"

import { queryKeys } from "./keys"

export const useProductsQuery = (params?: ProductListParams) =>
  useQuery({
    queryKey: queryKeys.products.list(params),
    queryFn: () => productService.list(params),
  })
