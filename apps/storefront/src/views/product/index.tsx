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

export function Product({
  handle,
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
        handle={handle}
        product={product}
        region={region}
        images={images}
        reviewSummary={reviewSummary}
        details={details}
      />
      <ProductDetailsSection product={product} />
      <ProductReviewsSection reviews={reviews} />

      <div
        className="content-container my-16"
        data-testid="related-products-container"
      >
        <RelatedProductsSection product={product} countryCode={countryCode} />
      </div>
    </>
  )
}

export default Product
