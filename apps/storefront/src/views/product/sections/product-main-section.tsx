import { Suspense } from "react"

import {
  ImageGallery,
  type ImageGalleryImage,
} from "@components/image-gallery"
import { HttpTypes } from "@medusajs/types"
import ProductActions from "../components/product-actions"
import ProductActionsWrapper from "../components/product-actions-wrapper"
import ProductOnboardingCta from "../components/product-onboarding-cta"
import { RatingSummary } from "../components/rating-summary"
import { ProductReviewSummary } from "../types"

export function ProductMainSection({
  product,
  region,
  images,
  reviewSummary,
}: {
  product: HttpTypes.StoreProduct
  region: HttpTypes.StoreRegion
  images: HttpTypes.StoreProductImage[]
  reviewSummary: ProductReviewSummary | null
}) {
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
    <div
      className="content-container grid gap-8 py-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(360px,0.9fr)] lg:items-start lg:py-10"
      data-testid="product-container"
    >
      <div className="lg:sticky lg:top-28">
        <ImageGallery images={galleryImages} title={product.title} />
      </div>

      <section className="rounded-[2rem] border border-slate-100 bg-white p-5 shadow-sm md:p-8">
        <div className="mb-5 flex flex-wrap items-center gap-2 text-small-semi text-slate-500">
          {product.collection?.title && <span>{product.collection.title}</span>}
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
              <ProductActions disabled={true} product={product} region={region} />
            }
          >
            <ProductActionsWrapper id={product.id} region={region} />
          </Suspense>
        </div>
      </section>
    </div>
  )
}
