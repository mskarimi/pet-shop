import { HttpTypes } from "@medusajs/types"
import { Button, ProductCard, ProductCarousel, Section } from "@components/ui"
import { t } from "@lib/i18n"
import { HomeLink } from "../components/home-link"

export function ProductShowcase({
  title,
  description,
  products,
  countryCode,
  badge,
}: {
  title: string
  description: string
  products: HttpTypes.StoreProduct[]
  countryCode: string
  badge?: string
}) {
  if (!products.length) {
    return null
  }

  return (
    <Section
      title={title}
      description={description}
      action={
        <HomeLink countryCode={countryCode} href="/categories">
          <Button variant="outline">{t("home.viewAll")}</Button>
        </HomeLink>
      }
    >
      <ProductCarousel>
        {products.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            href={`/products/${product.handle}`}
            badge={badge}
          />
        ))}
      </ProductCarousel>
    </Section>
  )
}
