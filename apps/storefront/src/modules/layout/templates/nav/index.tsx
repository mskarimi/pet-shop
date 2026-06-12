import { Suspense } from "react"

import { listCategories } from "@lib/data/categories"
import type { StoreProductCategory } from "@lib/data/categories"
import { t } from "@lib/i18n"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import CartButton from "@modules/layout/components/cart-button"
import SideMenu from "@modules/layout/components/side-menu"

const NAV_CATEGORY_LIMIT = 6

const getNavbarCategories = async () => {
  return listCategories({ limit: NAV_CATEGORY_LIMIT })
    .then((categories) =>
      categories
        .filter((category) => !category.parent_category)
        .slice(0, NAV_CATEGORY_LIMIT),
    )
    .catch(() => [] as StoreProductCategory[])
}

const CategoryNavigation = ({
  categories,
}: {
  categories: StoreProductCategory[]
}) => {
  if (!categories.length) {
    return (
      <LocalizedClientLink
        className="whitespace-nowrap transition-colors hover:text-ui-fg-base"
        href="/categories"
        data-testid="nav-categories-link"
      >
        {t("navigation.categories")}
      </LocalizedClientLink>
    )
  }

  return (
    <ul className="flex min-w-0 items-center gap-x-4 overflow-x-auto whitespace-nowrap no-scrollbar small:gap-x-6">
      {categories.map((category) => (
        <li key={category.id}>
          <LocalizedClientLink
            className="transition-colors hover:text-ui-fg-base"
            href={`/categories/${category.handle}`}
            data-testid="nav-category-link"
          >
            {category.name}
          </LocalizedClientLink>
        </li>
      ))}
    </ul>
  )
}

export default async function Nav() {
  const categories = await getNavbarCategories()

  return (
    <div className="sticky top-0 inset-x-0 z-50 group">
      <header className="relative h-16 mx-auto border-b duration-200 bg-white border-ui-border-base">
        <nav
          aria-label={t("navigation.menu")}
          className="content-container txt-xsmall-plus text-ui-fg-subtle flex items-center justify-between gap-x-4 w-full h-full text-small-regular"
        >
          <div className="flex min-w-0 flex-1 items-center gap-x-4 h-full small:gap-x-6">
            <LocalizedClientLink
              href="/"
              className="txt-compact-xlarge-plus flex shrink-0 items-center gap-x-2 transition-colors hover:text-ui-fg-base"
              data-testid="nav-home-link"
              aria-label={t("brand.name")}
            >
              <span
                className="flex h-8 w-8 items-center justify-center rounded-full bg-ui-bg-subtle text-base"
                aria-hidden="true"
              >
                🐾
              </span>
              <span className="uppercase">{t("brand.name")}</span>
            </LocalizedClientLink>

            <div className="hidden min-w-0 items-center h-full medium:flex">
              <CategoryNavigation categories={categories} />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-x-4 h-full small:gap-x-6">
            <div className="flex h-full medium:hidden">
              <SideMenu categories={categories} />
            </div>
            <div className="hidden small:flex items-center gap-x-6 h-full">
              <LocalizedClientLink
                className="hover:text-ui-fg-base"
                href="/account"
                data-testid="nav-account-link"
              >
                {t("navigation.account")}
              </LocalizedClientLink>
            </div>
            <Suspense
              fallback={
                <LocalizedClientLink
                  className="hover:text-ui-fg-base flex gap-2"
                  href="/cart"
                  data-testid="nav-cart-link"
                >
                  {t("navigation.cartWithCount", { count: 0 })}
                </LocalizedClientLink>
              }
            >
              <CartButton />
            </Suspense>
          </div>
        </nav>
      </header>
    </div>
  )
}
