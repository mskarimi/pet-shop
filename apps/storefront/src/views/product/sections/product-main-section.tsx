import {
  ImageGallery,
  type ImageGalleryImage,
} from "@components/image-gallery"
import { t } from "@lib/i18n"
import { HttpTypes } from "@medusajs/types"
import ProductActions from "../components/product-actions"
import ProductOnboardingCta from "../components/product-onboarding-cta"
import { RatingSummary } from "../components/rating-summary"
import { ProductReviewSummary } from "../types"

export function ProductMainSection({
  handle,
  product,
  region,
  images,
  reviewSummary,
}: {
  handle: string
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
    <section
      className="content-container py-5 md:py-8 lg:py-10"
      data-testid="product-container"
    >
      <div className="grid gap-6 md:grid-cols-[minmax(0,0.98fr)_minmax(380px,0.82fr)] md:items-start xl:gap-10">
        <div className="mx-auto w-full max-w-[620px] md:sticky md:top-28 md:mx-0 md:max-w-none">
          <ImageGallery
            images={galleryImages}
            title={product.title}
            className="md:max-w-[620px]"
          />
        </div>

        <div className="rounded-[2rem] border border-slate-100 bg-white p-4 shadow-sm ring-1 ring-slate-950/[0.03] md:p-6 lg:p-7">
          <div className="flex flex-col gap-5">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-small-semi text-slate-500">
                {product.collection?.title && (
                  <span className="rounded-full bg-slate-50 px-3 py-1 ring-1 ring-slate-100">
                    {product.collection.title}
                  </span>
                )}
                {product.type?.value && (
                  <span className="rounded-full bg-slate-50 px-3 py-1 ring-1 ring-slate-100">
                    {product.type.value}
                  </span>
                )}
              </div>

              <div className="space-y-3">
                <h1
                  className="text-3xl-semi leading-tight text-slate-950 md:text-[2.5rem] md:leading-[1.2]"
                  data-testid="product-title"
                >
                  {product.title}
                </h1>

                <div className="flex flex-wrap items-center gap-3">
                  <RatingSummary summary={reviewSummary} />
                  {product.tags?.map((tag) =>
                    tag.value ? (
                      <span
                        key={tag.id}
                        className="rounded-full bg-emerald-50 px-3 py-1 text-small-semi text-emerald-700 ring-1 ring-emerald-100"
                      >
                        {tag.value}
                      </span>
                    ) : null,
                  )}
                </div>
              </div>

              {product.subtitle && (
                <p className="text-base-regular leading-7 text-slate-600">
                  {product.subtitle}
                </p>
              )}
            </div>

            <div className="h-px bg-slate-100" />

            <div
              className="rounded-[1.5rem] border border-slate-100 bg-slate-50/70 p-4 md:p-5"
              aria-label={t("product.purchaseOptions")}
            >
              <div className="flex flex-col gap-y-5">
                <ProductOnboardingCta />
                <ProductActions
                  handle={handle}
                  product={product}
                  region={region}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
