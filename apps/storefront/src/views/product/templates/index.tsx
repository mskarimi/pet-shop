import React, { Suspense } from "react"

import { t } from "@lib/i18n"
import {
  ImageGallery,
  type ImageGalleryImage,
} from "@components/ui/image-gallery"
import ProductActions from "@views/product/components/product-actions"
import ProductOnboardingCta from "@views/product/components/product-onboarding-cta"
import RelatedProducts from "@views/product/components/related-products"
import SkeletonRelatedProducts from "@modules/skeletons/templates/skeleton-related-products"
import { notFound } from "next/navigation"
import { HttpTypes } from "@medusajs/types"

import ProductActionsWrapper from "./product-actions-wrapper"

type ProductTemplateProps = {
  product: HttpTypes.StoreProduct
  region: HttpTypes.StoreRegion
  countryCode: string
  images: HttpTypes.StoreProductImage[]
}

type Review = {
  id: string
  author?: string
  title?: string
  comment: string
  rating?: number
  createdAt?: string
}

type DetailItem = {
  label: string
  value: string
}

const isRecord = (value: unknown): value is Record<string, unknown> => {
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

const getReviewSummary = (metadata: Record<string, unknown> | null) => {
  if (!metadata) {
    return null
  }

  const rating = readNumber(metadata, [
    "rating",
    "average_rating",
    "avg_rating",
    "review_average",
  ])
  const count = readNumber(metadata, [
    "review_count",
    "reviews_count",
    "comment_count",
    "comments_count",
  ])

  if (rating === undefined && count === undefined) {
    return null
  }

  return { rating, count }
}

const getReviews = (metadata: Record<string, unknown> | null): Review[] => {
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

    const comment = readString(entry, ["comment", "body", "content", "text"])

    if (!comment) {
      return []
    }

    return [
      {
        id: readString(entry, ["id"]) ?? `${index}-${comment}`,
        author: readString(entry, ["author", "name", "customer_name"]),
        title: readString(entry, ["title", "subject"]),
        comment,
        rating: readNumber(entry, ["rating", "score"]),
        createdAt: readString(entry, ["created_at", "createdAt", "date"]),
      },
    ]
  })
}

const buildDetails = (product: HttpTypes.StoreProduct): DetailItem[] => {
  const dimensions =
    product.length && product.width && product.height
      ? `${product.length} × ${product.width} × ${product.height}`
      : undefined

  const items: Array<DetailItem | null> = [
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

  return items.filter((item): item is DetailItem => Boolean(item))
}

const RatingSummary = ({
  summary,
}: {
  summary: { rating?: number; count?: number } | null
}) => {
  if (!summary) {
    return null
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-small-semi text-slate-600">
      {summary.rating !== undefined && (
        <span className="inline-flex items-center gap-1 text-amber-500">
          <span aria-hidden="true">★★★★★</span>
          <span className="text-slate-700">{summary.rating.toFixed(1)}</span>
        </span>
      )}
      {summary.count !== undefined && (
        <span>
          {summary.count} {t("product.reviews")}
        </span>
      )}
    </div>
  )
}

const ProductSections = ({
  product,
  details,
}: {
  product: HttpTypes.StoreProduct
  details: DetailItem[]
}) => {
  const hasDescription = Boolean(product.description?.trim())
  const hasDetails = details.length > 0

  if (!hasDescription && !hasDetails) {
    return null
  }

  return (
    <section className="content-container mt-10 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
      {hasDescription && (
        <article className="rounded-[2rem] border border-slate-100 bg-white p-6 shadow-sm">
          <h2 className="text-xl-semi text-slate-950">
            {t("product.description")}
          </h2>
          <p className="mt-4 whitespace-pre-line text-base-regular leading-7 text-slate-600">
            {product.description}
          </p>
        </article>
      )}

      {hasDetails && (
        <article className="rounded-[2rem] border border-slate-100 bg-white p-6 shadow-sm">
          <h2 className="text-xl-semi text-slate-950">
            {t("product.details")}
          </h2>
          <dl className="mt-4 divide-y divide-slate-100">
            {details.map((item) => (
              <div
                key={item.label}
                className="grid grid-cols-2 gap-4 py-3 text-small-regular"
              >
                <dt className="font-semibold text-slate-500">{item.label}</dt>
                <dd className="text-slate-900">{item.value}</dd>
              </div>
            ))}
          </dl>
        </article>
      )}
    </section>
  )
}

const ReviewsSection = ({ reviews }: { reviews: Review[] }) => {
  if (!reviews.length) {
    return null
  }

  return (
    <section className="content-container mt-10">
      <div className="rounded-[2rem] border border-slate-100 bg-white p-6 shadow-sm">
        <div className="mb-6 flex items-center justify-between gap-4">
          <h2 className="text-xl-semi text-slate-950">
            {t("product.comments")}
          </h2>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-small-semi text-slate-600">
            {reviews.length}
          </span>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {reviews.map((review) => (
            <article
              key={review.id}
              className="rounded-3xl border border-slate-100 bg-slate-50 p-5"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  {review.title && (
                    <h3 className="text-base-semi text-slate-900">
                      {review.title}
                    </h3>
                  )}
                  {review.author && (
                    <p className="text-small-regular text-slate-500">
                      {review.author}
                    </p>
                  )}
                </div>
                {review.rating !== undefined && (
                  <span className="text-small-semi text-amber-500">
                    ★ {review.rating.toFixed(1)}
                  </span>
                )}
              </div>
              <p className="text-base-regular leading-7 text-slate-600">
                {review.comment}
              </p>
              {review.createdAt && (
                <p className="mt-4 text-small-regular text-slate-400">
                  {review.createdAt}
                </p>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

const ProductTemplate: React.FC<ProductTemplateProps> = ({
  product,
  region,
  countryCode,
  images,
}) => {
  if (!product || !product.id) {
    return notFound()
  }

  const metadata = isRecord(product.metadata) ? product.metadata : null
  const reviewSummary = getReviewSummary(metadata)
  const reviews = getReviews(metadata)
  const details = buildDetails(product)
  const galleryImages: ImageGalleryImage[] = images.flatMap((image) =>
    image.url
      ? [
          {
            id: image.id,
            src: image.url,
            alt: product.title,
          },
        ]
      : [],
  )

  return (
    <>
      <div
        className="content-container grid gap-8 py-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(360px,0.9fr)] lg:items-start lg:py-10"
        data-testid="product-container"
      >
        <div className="lg:sticky lg:top-28">
          <ImageGallery images={galleryImages} title={product.title} />
        </div>

        <section className="rounded-[2rem] border border-slate-100 bg-white p-5 shadow-sm md:p-8">
          <div className="mb-5 flex flex-wrap items-center gap-2 text-small-semi text-slate-500">
            {product.collection?.title && (
              <span>{product.collection.title}</span>
            )}
            {product.collection?.title && product.type?.value && <span>/</span>}
            {product.type?.value && <span>{product.type.value}</span>}
          </div>

          <h1
            className="text-3xl-semi leading-tight text-slate-950"
            data-testid="product-title"
          >
            {product.title}
          </h1>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <RatingSummary summary={reviewSummary} />
            {product.tags?.map((tag) =>
              tag.value ? (
                <span
                  key={tag.id}
                  className="rounded-full bg-emerald-50 px-3 py-1 text-small-semi text-emerald-700"
                >
                  {tag.value}
                </span>
              ) : null,
            )}
          </div>

          {product.subtitle && (
            <p className="mt-5 text-base-regular leading-7 text-slate-600">
              {product.subtitle}
            </p>
          )}

          <div className="my-6 h-px bg-slate-100" />

          <div className="flex flex-col gap-y-6">
            <ProductOnboardingCta />
            <Suspense
              fallback={
                <ProductActions
                  disabled={true}
                  product={product}
                  region={region}
                />
              }
            >
              <ProductActionsWrapper id={product.id} region={region} />
            </Suspense>
          </div>
        </section>
      </div>

      <ProductSections product={product} details={details} />
      <ReviewsSection reviews={reviews} />

      <div
        className="content-container my-16"
        data-testid="related-products-container"
      >
        <Suspense fallback={<SkeletonRelatedProducts />}>
          <RelatedProducts product={product} countryCode={countryCode} />
        </Suspense>
      </div>
    </>
  )
}

export default ProductTemplate
