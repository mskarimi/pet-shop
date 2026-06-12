import { t } from "@lib/i18n"
import { HttpTypes } from "@medusajs/types"
import {
  productRatingMetadataKeys,
  productReviewAuthorKeys,
  productReviewCountMetadataKeys,
  productReviewTextKeys,
} from "../constants"
import { ProductDetailItem, ProductReview, ProductReviewSummary } from "../types"

export const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

const readString = (record: Record<string, unknown>, keys: string[]) => {
  for (const key of keys) {
    const value = record[key]

    if (typeof value === "string" && value.trim()) {
      return value.trim()
    }
  }

  return undefined
}

const readNumber = (record: Record<string, unknown>, keys: string[]) => {
  for (const key of keys) {
    const value = record[key]

    if (typeof value === "number" && Number.isFinite(value)) {
      return value
    }

    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value)

      if (Number.isFinite(parsed)) {
        return parsed
      }
    }
  }

  return undefined
}

export const getReviewSummary = (
  metadata: Record<string, unknown> | null,
): ProductReviewSummary | null => {
  if (!metadata) {
    return null
  }

  const rating = readNumber(metadata, productRatingMetadataKeys)
  const count = readNumber(metadata, productReviewCountMetadataKeys)

  if (rating === undefined && count === undefined) {
    return null
  }

  return { rating, count }
}

export const getReviews = (
  metadata: Record<string, unknown> | null,
): ProductReview[] => {
  if (!metadata) {
    return []
  }

  const source = metadata.reviews ?? metadata.comments

  if (!Array.isArray(source)) {
    return []
  }

  return source.flatMap((entry, index) => {
    if (!isRecord(entry)) {
      return []
    }

    const comment = readString(entry, productReviewTextKeys)

    if (!comment) {
      return []
    }

    return [
      {
        id: readString(entry, ["id"]) ?? `${index}-${comment}`,
        author: readString(entry, productReviewAuthorKeys),
        title: readString(entry, ["title", "subject"]),
        comment,
        rating: readNumber(entry, ["rating", "score"]),
        createdAt: readString(entry, ["created_at", "createdAt", "date"]),
      },
    ]
  })
}

export const buildProductDetails = (
  product: HttpTypes.StoreProduct,
): ProductDetailItem[] => {
  const dimensions =
    product.length && product.width && product.height
      ? `${product.length} × ${product.width} × ${product.height}`
      : undefined

  const items: Array<ProductDetailItem | null> = [
    product.material
      ? { label: t("product.material"), value: product.material }
      : null,
    product.origin_country
      ? { label: t("product.originCountry"), value: product.origin_country }
      : null,
    product.type?.value
      ? { label: t("product.type"), value: product.type.value }
      : null,
    product.weight
      ? { label: t("product.weight"), value: `${product.weight} g` }
      : null,
    dimensions ? { label: t("product.dimensions"), value: dimensions } : null,
  ]

  return items.filter((item): item is ProductDetailItem => Boolean(item))
}
