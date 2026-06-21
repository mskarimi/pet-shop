import type { StoreProductCategory } from "@lib/data/categories"
import { listCategories } from "@lib/data/categories"
import { t } from "@lib/i18n"
import type { HttpTypes } from "@medusajs/types"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import HeaderAccount from "@modules/layout/components/header-account"

import CategoryNavigationLink from "./category-navigation-link"
import CartDropdown from "@modules/layout/components/cart-dropdown"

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
      <CategoryNavigationLink href="/categories" testId="nav-categories-link">
        {t("navigation.categories")}
      </CategoryNavigationLink>
    )
  }

  return (
    <ul className="flex min-w-0 items-center gap-2 overflow-x-auto whitespace-nowrap no-scrollbar">
      {categories.map((category) => (
        <li key={category.id}>
          <CategoryNavigationLink
            href={`/categories/${category.handle}`}
            testId="nav-category-link"
          >
            {category.name}
          </CategoryNavigationLink>
        </li>
      ))}
    </ul>
  )
}

export default async function Nav({
  customer,
}: {
  customer: HttpTypes.StoreCustomer | null
}) {
  const categories = await getNavbarCategories()

  return (
    <div className="sticky inset-x-0 top-0 z-50 group md:pt-3 md:px-4">
      <header className="relative mx-auto h-16 max-w-[1440px] overflow-hidden md:rounded-[1.75rem] md:border border-ui-border-base bg-white/95 shadow-[0_12px_30px_rgba(15,23,42,0.08)] backdrop-blur supports-[backdrop-filter]:bg-white/85">
        <nav
          aria-label={t("navigation.menu")}
          className="flex h-full w-full items-center justify-between gap-x-4 px-4 text-small-regular text-slate-500 md:px-5"
          dir="rtl"
        >
          <div className="flex h-full min-w-0 flex-1 items-center gap-x-3 md:gap-x-5">
            <LocalizedClientLink
              href="/"
              className="text-lg leading-5 font-medium flex shrink-0 items-center gap-x-2 rounded-2xl px-1 py-1 text-slate-950 transition-colors hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
              data-testid="nav-home-link"
              aria-label={t("brand.name")}
            >
              <span
                className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-50 text-base shadow-inner ring-1 ring-emerald-100"
                aria-hidden="true"
              >
                🐾
              </span>
              <span className="font-black tracking-tight">
                {t("brand.name")}
              </span>
            </LocalizedClientLink>

            <div className="hidden min-w-0 items-center h-full md:flex">
              <CategoryNavigation categories={categories} />
            </div>
          </div>

          <div className="flex h-full shrink-0 items-center gap-x-3 md:gap-x-4">
            <div className="hidden h-full items-center md:flex">
              <HeaderAccount customer={customer} />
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
