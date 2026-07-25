import { Container } from "@components/ui"
import type { StoreProductCategory } from "@lib/data/categories"
import { t } from "@lib/i18n"
import BrandLogo from "@modules/common/components/logo"
import { getCategoryHref } from "@views/category/utils"
import Link from "next/link"

const sortByRank = (categories: StoreProductCategory[]) =>
  [...categories].sort(
    (first, second) =>
      (first.rank ?? Number.MAX_SAFE_INTEGER) -
        (second.rank ?? Number.MAX_SAFE_INTEGER) ||
      first.name.localeCompare(second.name, "fa"),
  )

export function CategoryDiscovery({
  rootCategories,
}: {
  rootCategories: StoreProductCategory[]
}) {
  if (!rootCategories.length) return null

  return (
    <section
      className="py-8 small:py-12"
      aria-labelledby="home-categories-title"
    >
      <Container>
        <div className="mb-6 flex flex-col gap-2 small:mb-8 small:flex-row small:items-end small:justify-between">
          <div>
            <p className="text-small-semi text-primary">
              {t("home.categoriesEyebrow")}
            </p>
            <h2
              id="home-categories-title"
              className="mt-2 text-2xl-semi text-foreground small:text-3xl-semi"
            >
              {t("home.categoriesTitle")}
            </h2>
          </div>
          <Link
            href="/categories"
            className="text-base-semi text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {t("home.viewAllCategories")}
          </Link>
        </div>
        <div className="grid gap-4 medium:grid-cols-2">
          {rootCategories.map((category) => {
            const children = sortByRank(category.category_children ?? []).slice(
              0,
              6,
            )
            return (
              <article
                key={category.id}
                className="overflow-hidden rounded-large border border-border bg-card shadow-sm"
              >
                <div className="flex items-start justify-between gap-4 border-b border-border bg-muted p-5 small:p-6">
                  <div>
                    <p className="text-small-semi text-primary">
                      {t("home.shopForPet")}
                    </p>
                    <h3 className="mt-2 text-xl-semi text-foreground">
                      {category.name}
                    </h3>
                    {category.description ? (
                      <p className="mt-2 text-base-regular text-muted-foreground">
                        {category.description}
                      </p>
                    ) : null}
                  </div>
                  <BrandLogo
                    label={t("brand.name")}
                    variant="minimal"
                    className="w-16 bg-muted opacity-75"
                    sizes="64px"
                  />
                </div>
                <div className="p-5 small:p-6">
                  {children.length ? (
                    <ul
                      className="grid grid-cols-1 gap-2 xsmall:grid-cols-2"
                      aria-label={t("home.categoryNeeds", {
                        category: category.name,
                      })}
                    >
                      {children.map((child) => (
                        <li key={child.id}>
                          <Link
                            href={getCategoryHref({
                              rootHandle: category.handle,
                              categoryHandle: child.handle,
                            })}
                            className="group flex min-h-11 items-center justify-between rounded-rounded border border-border px-3 py-2 text-base-semi text-foreground transition-colors hover:border-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                          >
                            <span className="truncate">{child.name}</span>
                            <span aria-hidden className="text-primary">
                              ←
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <Link
                    href={getCategoryHref({ rootHandle: category.handle })}
                    className="mt-4 inline-flex min-h-11 items-center text-base-semi text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    {t("home.viewCategory", { category: category.name })}
                  </Link>
                </div>
              </article>
            )
          })}
        </div>
      </Container>
    </section>
  )
}
