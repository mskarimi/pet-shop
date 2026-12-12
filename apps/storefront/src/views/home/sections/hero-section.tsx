import { Button, Container } from "@components/ui"
import { EditorialMarkdown } from "@components/editorial-markdown"
import type { StoreProductCategory } from "@lib/data/categories"
import { t } from "@lib/i18n"
import BrandLogo from "@modules/common/components/logo"
import { getCategoryHref } from "@lib/util/category-navigation"
import Image from "next/image"
import Link from "next/link"
import type { HomeHero } from "@lib/strapi/types"

export function HeroSection({
  rootCategories,
  hero,
}: {
  rootCategories: StoreProductCategory[]
  hero?: HomeHero | null
}) {
  const primaryCategories = rootCategories.slice(0, 2)

  return (
    <section className="bg-background pb-8 pt-5 small:pb-12">
      <Container>
        <div className="relative overflow-hidden rounded-large border border-border bg-primary px-6 py-10 text-primary-foreground shadow-sm small:px-12 small:py-16">
          <div
            className="absolute -left-20 -top-20 size-64 rounded-full bg-brand-sage/30 blur-3xl"
            aria-hidden
          />
          <div className="relative grid gap-8 small:grid-cols-[1fr_auto] small:items-center">
            <div className="max-w-2xl">
              <p className="text-small-semi text-brand-cream">
                {hero?.eyebrow ?? t("home.heroEyebrow")}
              </p>
              <h1 className="mt-3 text-3xl-semi small:text-[44px] small:leading-[1.3]">
                {hero?.title ?? t("home.heroTitle")}
              </h1>
              <EditorialMarkdown
                source={hero?.description ?? t("home.heroDescription")}
                className="mt-4 max-w-xl text-base-regular text-primary-foreground/85"
              />
              <div className="mt-7 flex flex-wrap gap-3">
                <Link href={hero?.primaryCtaHref ?? "/categories"}>
                  <Button size="lg" variant="secondary">
                    {hero?.primaryCtaLabel ?? t("home.exploreProducts")}
                  </Button>
                </Link>
                {primaryCategories.map((category) => (
                  <Link
                    key={category.id}
                    href={getCategoryHref({ rootHandle: category.handle })}
                    className="inline-flex min-h-11 items-center rounded-rounded border border-primary-foreground/40 px-4 text-base-semi text-primary-foreground hover:bg-card hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-card focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
                  >
                    {category.name}
                  </Link>
                ))}
              </div>
            </div>
            {hero?.image ? (
              <Image
                src={hero.image.url}
                alt={hero.image.alternativeText || hero.title}
                width={hero.image.width || 768}
                height={hero.image.height || 512}
                className="hidden min-h-48 w-64 rounded-large bg-card/95 object-cover small:block"
              />
            ) : (
              <BrandLogo
                label={t("brand.name")}
                className="hidden min-w-64 rounded-large bg-card/95 p-5 small:block"
                sizes="192px"
              />
            )}
          </div>
        </div>
      </Container>
    </section>
  )
}
