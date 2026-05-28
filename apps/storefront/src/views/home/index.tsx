import { HttpTypes } from "@medusajs/types"
import { getHomeProducts } from "./services"
import { BlogSection } from "./sections/blog-section"
import { BrandShowcase } from "./sections/brand-showcase"
import { CampaignSection } from "./sections/campaign-section"
import { CategoryShortcuts } from "./sections/category-shortcuts"
import { HeroSection } from "./sections/hero-section"
import { MobileStickyActions } from "./sections/mobile-sticky-actions"
import { NewsletterSection } from "./sections/newsletter-section"
import { ProductShowcase } from "./sections/product-showcase"
import { PromotionalBanners } from "./sections/promotional-banners"

export async function HomeView({
  countryCode,
  region,
}: {
  countryCode: string
  region: HttpTypes.StoreRegion
}) {
  const { popularProducts, bestSellerProducts } = await getHomeProducts(region)

  return (
    <main className="min-h-screen bg-slate-50 pb-20 small:pb-0">
      <HeroSection countryCode={countryCode} />
      <CategoryShortcuts countryCode={countryCode} />
      <ProductShowcase
        countryCode={countryCode}
        title="Popular right now"
        description="A horizontally scrollable shelf optimized for fast product comparison on every screen size."
        products={popularProducts}
        badge="Popular"
      />
      <PromotionalBanners />
      <BrandShowcase />
      <ProductShowcase
        countryCode={countryCode}
        title="Best sellers"
        description="High-confidence picks for food, care, and play, presented with price, rating, and quick action affordances."
        products={
          bestSellerProducts.length ? bestSellerProducts : popularProducts
        }
        badge="Best seller"
      />
      <CampaignSection countryCode={countryCode} />
      <BlogSection />
      <NewsletterSection />
      <MobileStickyActions countryCode={countryCode} />
    </main>
  )
}
