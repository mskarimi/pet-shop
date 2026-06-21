"use client"

import {
  useAddToCartMutation,
  useCurrentCartQuery,
  useDeleteCartLineItemMutation,
  useUpdateCartLineItemMutation,
} from "@queries/cart"
import { useProductDetail, useProductVariantByOptions } from "@queries/products"
import { useIntersection } from "@lib/hooks/use-in-view"
import { HttpTypes } from "@medusajs/types"
import { isEqual } from "lodash"
import { useEffect, useMemo, useRef, useState } from "react"
import { PRODUCT_FALLBACK_MAX_QUANTITY } from "../constants"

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

export function useProductActions({
  handle,
  product: initialProduct,
  regionId,
}: {
  handle: string
  product: HttpTypes.StoreProduct
  regionId?: string
}) {
  const [options, setOptions] = useState<Record<string, string | undefined>>({})
  const [quantity, setQuantity] = useState(0)
  const actionsRef = useRef<HTMLDivElement>(null)
  const inView = useIntersection(actionsRef, "0px")
  const addToCartMutation = useAddToCartMutation()
  const updateLineItemMutation = useUpdateCartLineItemMutation()
  const deleteLineItemMutation = useDeleteCartLineItemMutation()
  const cartQuery = useCurrentCartQuery()
  const productQuery = useProductDetail({ handle, regionId })
  const product = productQuery.data ?? initialProduct

  useEffect(() => {
    if (product.variants?.length === 1) {
      const variantOptions = optionsAsKeymap(product.variants[0].options)
      setOptions(variantOptions ?? {})
    }
  }, [product.variants])

  const setOptionValue = (optionId: string, value: string) => {
    setOptions((previousOptions) => ({
      ...previousOptions,
      [optionId]: value,
    }))
  }

  const isValidVariant = useMemo(() => {
    return product.variants?.some((variant) => {
      const variantOptions = optionsAsKeymap(variant.options)
      return isEqual(variantOptions, options)
    })
  }, [product.variants, options])

  const variantQuery = useProductVariantByOptions({
    product,
    regionId,
    options,
  })

  const selectedVariant = variantQuery.data ?? undefined

  const inStock = useMemo(() => {
    if (selectedVariant && !selectedVariant.manage_inventory) {
      return true
    }

    if (selectedVariant?.allow_backorder) {
      return true
    }

    return !!(
      selectedVariant?.manage_inventory &&
      (selectedVariant?.inventory_quantity || 0) > 0
    )
  }, [selectedVariant])

  const stockQuantity = selectedVariant?.manage_inventory
    ? (selectedVariant.inventory_quantity ?? 0)
    : null

  const maxQuantity =
    stockQuantity && stockQuantity > 0
      ? stockQuantity
      : PRODUCT_FALLBACK_MAX_QUANTITY

  const selectedCartLineItem = useMemo(() => {
    if (!selectedVariant?.id) {
      return undefined
    }

    return cartQuery.data?.items?.find((item) => {
      return (
        item.variant_id === selectedVariant.id ||
        item.variant?.id === selectedVariant.id
      )
    })
  }, [cartQuery.data?.items, selectedVariant?.id])

  const cartQuantity = selectedCartLineItem?.quantity ?? 0

  useEffect(() => {
    setQuantity(Math.min(cartQuantity, maxQuantity))
  }, [cartQuantity, maxQuantity, selectedVariant?.id])

  const handleQuantityChange = (nextQuantity: number) => {
    setQuantity(Math.max(0, Math.min(maxQuantity, nextQuantity)))
  }

  const hasCartQuantityChanged = quantity !== cartQuantity
  const isAdding =
    addToCartMutation.isPending ||
    updateLineItemMutation.isPending ||
    deleteLineItemMutation.isPending
  const canSubmitCartQuantity = Boolean(
    selectedVariant?.id &&
    isValidVariant &&
    !variantQuery.isFetching &&
    !isAdding &&
    hasCartQuantityChanged &&
    (inStock || (selectedCartLineItem && quantity === 0)) &&
    (quantity > 0 || selectedCartLineItem),
  )

  const handleAddToCart = async () => {
    if (!selectedVariant?.id || !canSubmitCartQuantity) return null

    if (quantity > 0 && selectedCartLineItem?.id) {
      await updateLineItemMutation.mutateAsync({
        lineId: selectedCartLineItem.id,
        quantity,
      })
      return null
    }

    if (quantity > 0) {
      await addToCartMutation.mutateAsync({
        variantId: selectedVariant.id,
        quantity,
      })
      return null
    }

    if (selectedCartLineItem?.id) {
      await deleteLineItemMutation.mutateAsync(selectedCartLineItem.id)
    }

    return null
  }

  return {
    actionsRef,
    handleAddToCart,
    inStock,
    inView,
    canSubmitCartQuantity,
    isAdding,
    isValidVariant,
    maxQuantity,
    options,
    quantity,
    selectedVariant,
    variantError: variantQuery.error,
    variantLoading: variantQuery.isFetching,
    setOptionValue,
    setQuantity: handleQuantityChange,
    stockQuantity,
  }
}
