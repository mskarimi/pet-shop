import { ImageGallery, type ImageGalleryImage } from "@components/image-gallery"
import { t } from "@lib/i18n"
import { normalizeCommerceMediaUrl } from "@lib/media/public-url"
import {
  ArrowsPointingOut,
  CubeSolid,
  Globe,
  InformationCircle,
  Tag,
} from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import ProductActions from "../components/product-actions"
import ProductOnboardingCta from "../components/product-onboarding-cta"
import { RatingSummary } from "../components/rating-summary"
import { ProductDetailItem, ProductReviewSummary } from "../types"

const getDetailIcon = (label: string) => {
  const iconClassName = "size-4"

  if (label === t("product.material") || label === t("product.type")) {
    return <Tag className={iconClassName} aria-hidden="true" />
  }

  if (label === t("product.originCountry")) {
    return <Globe className={iconClassName} aria-hidden="true" />
  }

  if (label === t("product.weight")) {
    return <CubeSolid className={iconClassName} aria-hidden="true" />
  }

  if (label === t("product.dimensions")) {
    return <ArrowsPointingOut className={iconClassName} aria-hidden="true" />
  }

  return <InformationCircle className={iconClassName} aria-hidden="true" />
}

export function ProductMainSection({
  handle,
  product,
  region,
  images,
  reviewSummary,
  details,
}: {
  handle: string
  product: HttpTypes.StoreProduct
  region: HttpTypes.StoreRegion
  images: HttpTypes.StoreProductImage[]
  reviewSummary: ProductReviewSummary | null
  details: ProductDetailItem[]
}) {
  const galleryImages: ImageGalleryImage[] = images.flatMap((image) => {
    const src = normalizeCommerceMediaUrl(image.url)
    return src
      ? [
          {
            id: image.id,
            src,
            alt: product.title,
          },
        ]
      : []
  })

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

            {details.length > 0 && (
              <section aria-labelledby="product-details-heading">
                <div className="mb-3 flex items-center gap-2">
                  <span
                    className="flex size-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"
                    aria-hidden="true"
                  >
                    <InformationCircle className="size-4" />
                  </span>
                  <h2
                    id="product-details-heading"
                    className="text-base-semi text-slate-900"
                  >
                    {t("product.details")}
                  </h2>
                </div>

                <dl className="grid gap-2 sm:grid-cols-2">
                  {details.map((item) => (
                    <div
                      key={item.label}
                      className="flex min-w-0 items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-3"
                    >
                      <span
                        className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white text-emerald-700 shadow-sm ring-1 ring-slate-950/[0.03]"
                        aria-hidden="true"
                      >
                        {getDetailIcon(item.label)}
                      </span>
                      <div className="min-w-0">
                        <dt className="text-xs font-medium text-slate-500">
                          {item.label}
                        </dt>
                        <dd className="break-words text-small-semi text-slate-900">
                          {item.value}
                        </dd>
                      </div>
                    </div>
                  ))}
                </dl>
              </section>
            )}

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
