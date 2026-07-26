"use client"

import { HttpTypes } from "@medusajs/types"
import { useQuery } from "@tanstack/react-query"
import { isEqual } from "lodash"

import { productService, ProductListParams } from "@lib/api/services/products"
import { variantService } from "@lib/api/services/variants"

import { queryKeys } from "./keys"

const optionsAsKeymap = (
  variantOptions: HttpTypes.StoreProductVariant["options"],
) => {
  return (
    variantOptions?.reduce((acc: Record<string, string>, varopt) => {
      if (varopt.option_id) acc[varopt.option_id] = varopt.value
      return acc
    }, {}) ?? {}
  )
}

export const useProductsQuery = (params?: ProductListParams) =>
  useQuery({
    queryKey: queryKeys.products.list(params),
    queryFn: () => productService.list(params),
  })

export const useProductDetail = ({
  handle,
  regionId,
}: {
  handle: string
  regionId?: string
}) =>
  useQuery({
    queryKey: queryKeys.products.detail(handle, regionId),
    queryFn: async () => {
      const response = await productService.list({
        handle,
        region_id: regionId,
        fields:
          "*variants.calculated_price,+variants.inventory_quantity,*variants.images,+metadata,+tags,*categories",
      })

      return response.products[0] ?? null
    },
    enabled: Boolean(handle && regionId),
  })

export const useProductVariantByOptions = ({
  product,
  regionId,
  options,
}: {
  product: HttpTypes.StoreProduct
  regionId?: string
  options: Record<string, string | undefined>
}) => {
  const hasRequiredOptions = (product.options ?? []).every(
    (option) => Boolean(option.id) && Boolean(options[option.id]),
  )

  const matchingVariantId = product.variants?.find((variant) => {
    const variantOptions = optionsAsKeymap(variant.options)
    return isEqual(variantOptions, options)
  })?.id

  return useQuery({
    queryKey: queryKeys.products.variantByOptions(product.id, options),
    queryFn: async () => {
      if (!matchingVariantId) {
        return null
      }

      const response = await variantService.retrieve(matchingVariantId, {
        region_id: regionId,
        fields: "*calculated_price,+inventory_quantity,*images",
      })

      return response.variant
    },
    enabled: Boolean(product.id && regionId && hasRequiredOptions),
    placeholderData: (previousData) => previousData,
  })
}
