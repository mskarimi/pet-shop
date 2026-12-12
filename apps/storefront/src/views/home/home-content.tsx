"use client"

import { t } from "@lib/i18n"
import {
  useHomeCategoriesQuery,
  useHomeNewestProductsQuery,
} from "@queries/home"
import { getCategoryTree } from "@lib/util/category-navigation"
import type { HomeHero } from "@lib/strapi/types"

import { CategoryDiscovery } from "./sections/category-discovery"
import { HeroSection } from "./sections/hero-section"
import { ProductShowcase } from "./sections/product-showcase"

export function HomeContent({
  regionId,
  hero,
}: {
  regionId: string
  hero?: HomeHero | null
}) {
  const { data: categories = [] } = useHomeCategoriesQuery()
  const { data: products = [] } = useHomeNewestProductsQuery(regionId)
  const rootCategories = getCategoryTree(categories).sort(
    (first, second) =>
      (first.rank ?? Number.MAX_SAFE_INTEGER) -
        (second.rank ?? Number.MAX_SAFE_INTEGER) ||
      first.name.localeCompare(second.name, "fa"),
  )

  return (
    <>
      <HeroSection rootCategories={rootCategories} hero={hero} />
      <CategoryDiscovery rootCategories={rootCategories} />
      <ProductShowcase
        title={t("home.newArrivalsTitle")}
        description={t("home.newArrivalsDescription")}
        products={products}
      />
    </>
  )
}
