import { HttpTypes } from "@medusajs/types"
import { Button, ProductCarousel, Section } from "@components/ui"
import { t } from "@lib/i18n"
import ProductCard from "@modules/common/components/product-card"
import Link from "next/link"

export function ProductShowcase({
  title,
  description,
  products,
}: {
  title: string
  description: string
  products: HttpTypes.StoreProduct[]
}) {
  if (!products.length) {
    return null
  }

  return (
    <Section
      title={title}
      description={description}
      action={
        <Link href="/categories?sortBy=created_at">
          <Button variant="outline">{t("home.viewAll")}</Button>
        </Link>
      }
    >
      <ProductCarousel viewportClassName='pb-3'>
        {products.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </ProductCarousel>
    </Section>
  )
}
