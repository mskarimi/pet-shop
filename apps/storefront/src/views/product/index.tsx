import { Suspense } from "react"

import SkeletonRelatedProducts from "@modules/skeletons/templates/skeleton-related-products"
import { notFound } from "next/navigation"
import { ProductDetailsSection } from "./sections/product-details-section"
import { ProductMainSection } from "./sections/product-main-section"
import { ProductReviewsSection } from "./sections/product-reviews-section"
import RelatedProductsSection from "./sections/related-products-section"
import { ProductViewProps } from "./types"
import {
  buildProductDetails,
  getReviews,
  getReviewSummary,
  isRecord,
} from "./utils"

export function ProductView({
  product,
  region,
  countryCode,
  images,
}: ProductViewProps) {
  if (!product || !product.id) {
    return notFound()
  }

  const metadata = isRecord(product.metadata) ? product.metadata : null
  const reviewSummary = getReviewSummary(metadata)
  const reviews = getReviews(metadata)
  const details = buildProductDetails(product)

  return (
    <>
      <ProductMainSection
        product={product}
        region={region}
        images={images}
        reviewSummary={reviewSummary}
      />
      <ProductDetailsSection product={product} details={details} />
      <ProductReviewsSection reviews={reviews} />

      <div
        className="content-container my-16"
        data-testid="related-products-container"
      >
        <Suspense fallback={<SkeletonRelatedProducts />}>
          <RelatedProductsSection product={product} countryCode={countryCode} />
        </Suspense>
      </div>
    </>
  )
}

export default ProductView
