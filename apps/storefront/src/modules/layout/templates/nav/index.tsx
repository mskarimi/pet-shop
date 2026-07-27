import type { StoreProductCategory } from "@lib/data/categories"
import { listCategories } from "@lib/data/categories"
import { t } from "@lib/i18n"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import HeaderAccount from "@modules/layout/components/header-account"
import { getCategoryTree } from "@views/category/utils"
import BrandLogo from "@modules/common/components/logo"

import CategoryNavigation from "./category-navigation"
import CategoryNavigationLink from "./category-navigation-link"
import CartDropdown from "@modules/layout/components/cart-dropdown"

const getNavbarCategories = async () => {
  return listCategories()
    .then(getCategoryTree)
    .catch(() => [] as StoreProductCategory[])
}

export default async function Nav() {
  const categories = await getNavbarCategories()

  return (
    <div className="sticky inset-x-0 top-0 z-50 group md:pt-3 md:px-4">
      <header className="relative mx-auto h-16 max-w-[1440px] overflow-visible border border-border bg-card/95 shadow-sm backdrop-blur md:rounded-[1.75rem] supports-[backdrop-filter]:bg-card/85">
        <nav
          aria-label={t("navigation.menu")}
          className="flex h-full w-full items-center justify-between gap-x-4 px-4 text-small-regular text-muted-foreground md:px-5"
          dir="rtl"
        >
          <div className="flex h-full min-w-0 flex-1 items-center gap-x-3 md:gap-x-5">
            <LocalizedClientLink
              href="/"
              className="flex shrink-0 items-center rounded-2xl px-1 py-1 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              data-testid="nav-home-link"
              aria-label={t("brand.name")}
            >
              <BrandLogo
                label={t("brand.name")}
                variant="minimal"
                sizes="(min-width: 768px) 66px, 56px"
                className="w-[56px] md:w-[66px]"
              />
            </LocalizedClientLink>

            <div className="hidden min-w-0 items-center h-full md:flex">
              <CategoryNavigation categories={categories} />
              <CategoryNavigationLink href="/blog" testId="nav-blog-link">
                {t("navigation.blog")}
              </CategoryNavigationLink>
            </div>
          </div>

          <div className="flex h-full shrink-0 items-center gap-x-3 md:gap-x-4">
            <div className="hidden h-full items-center md:flex">
              <HeaderAccount />
            </div>
            <div className="hidden md:flex">
              <CartDropdown />
            </div>
          </div>
        </nav>
      </header>
    </div>
  )
}
