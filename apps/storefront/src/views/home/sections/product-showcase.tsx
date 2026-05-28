import { HttpTypes } from "@medusajs/types"
import { Button, ProductCard, ProductCarousel, Section } from "@components/ui"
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
        <HomeLink countryCode={countryCode} href="/store">
          <Button variant="outline">View all</Button>
        </HomeLink>
      }
    >
      <ProductCarousel>
        {products.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            href={`/${countryCode}/products/${product.handle}`}
            badge={badge}
          />
        ))}
      </ProductCarousel>
    </Section>
  )
}
