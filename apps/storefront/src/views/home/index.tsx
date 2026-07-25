import { t } from "@lib/i18n"
import { listCategories } from "@lib/data/categories"
import { HttpTypes } from "@medusajs/types"
import { getCategoryTree } from "@views/category/utils"
import { getHomeProducts } from "./services"
import { CategoryDiscovery } from "./sections/category-discovery"
import { CheckoutCapabilities } from "./sections/checkout-capabilities"
import { HeroSection } from "./sections/hero-section"
import { ProductShowcase } from "./sections/product-showcase"

export async function HomeView({
  countryCode: _countryCode,
  region,
}: {
  countryCode: string
  region: HttpTypes.StoreRegion
}) {
  const [categories, products] = await Promise.all([
    listCategories({ limit: 1000 }).catch(() => []),
    getHomeProducts(region).catch(() => []),
  ])
  const rootCategories = getCategoryTree(categories).sort(
    (first, second) =>
      (first.rank ?? Number.MAX_SAFE_INTEGER) -
        (second.rank ?? Number.MAX_SAFE_INTEGER) ||
      first.name.localeCompare(second.name, "fa"),
  )

  return (
    <main className="min-h-screen bg-background pb-20 small:pb-0">
      <HeroSection rootCategories={rootCategories} />
      <CategoryDiscovery rootCategories={rootCategories} />
      <ProductShowcase
        title={t("home.newArrivalsTitle")}
        description={t("home.newArrivalsDescription")}
        products={products}
      />
      <CheckoutCapabilities />
    </main>
  )
}
