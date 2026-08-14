import type { HttpTypes } from "@medusajs/types"

export type LineItemOption = {
  title: string
  value: string
}

export const getLineItemOptions = (
  variant: HttpTypes.StoreProductVariant | undefined,
): LineItemOption[] => {
  const options = variant?.options

  if (!options?.length) {
    return []
  }

  return options.flatMap((option) => {
    const title = option.option?.title?.trim()
    const value = option.value?.trim()

    return title && value ? [{ title, value }] : []
  })
}
