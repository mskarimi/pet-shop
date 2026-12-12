import { notFound } from "next/navigation"
import { Breadcrumb } from "@components/ui"
import {
  categoryPathToBreadcrumbItems,
  selectProductCategoryPath,
} from "@lib/breadcrumbs"
import { t } from "@lib/i18n"
import { getCategoryHref } from "@lib/util/category-navigation"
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
  categories,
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
  const categoryPath = selectProductCategoryPath({
    productCategories: product.categories,
    categories,
  })
  const rootHandle = categoryPath[0]?.handle
  const breadcrumbItems = [
    { label: t("navigation.home"), href: "/" },
    ...categoryPathToBreadcrumbItems({
      path: categoryPath,
      hrefForCategory: (category) =>
        rootHandle && category.handle
          ? getCategoryHref({
              rootHandle,
              categoryHandle: category.handle,
            })
          : undefined,
    }),
    { label: product.title, current: true },
  ]

  return (
    <>
      <div className="content-container pt-5 md:pt-8">
        <Breadcrumb
          items={breadcrumbItems}
          ariaLabel={t("breadcrumb.ariaLabel")}
        />
      </div>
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
