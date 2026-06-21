import { t } from "@lib/i18n"
import { listCategories } from "@lib/data/categories"
import type { StoreProductCategory } from "@lib/data/categories"
import FastDelivery from "@modules/common/icons/fast-delivery"
import MapPin from "@modules/common/icons/map-pin"
import Package from "@modules/common/icons/package"
import Refresh from "@modules/common/icons/refresh"
import { Text, clx } from "@modules/common/components/ui"

import LocalizedClientLink from "@modules/common/components/localized-client-link"

const FOOTER_LINK_LIMIT = 6

const getFooterCategories = async () => {
  return listCategories({ limit: 12 })
    .then((categories) =>
      categories
        .filter((category) => !category.parent_category)
        .slice(0, FOOTER_LINK_LIMIT),
    )
    .catch(() => [] as StoreProductCategory[])
}

type FooterLink = {
  href: string
  label: string
  isPlaceholder?: boolean
}

type FooterSection = {
  title: string
  links: FooterLink[]
  testId?: string
}

const FooterLinkList = ({ section }: { section: FooterSection }) => (
  <div className="flex flex-col gap-y-4">
    <h3 className="text-small leading-[1.3rem] font-medium text-ui-fg-base">
      {section.title}
    </h3>
    <ul
      className="grid grid-cols-1 gap-y-3 text-small-regular text-ui-fg-subtle"
      data-testid={section.testId}
    >
      {section.links.map((link) => (
        <li key={`${section.title}-${link.label}`}>
          <LocalizedClientLink
            className={clx(
              "transition-colors hover:text-ui-fg-base",
              link.isPlaceholder && "text-ui-fg-muted",
            )}
            href={link.href}
            data-testid={
              section.testId === "footer-categories"
                ? "category-link"
                : undefined
            }
            aria-disabled={link.isPlaceholder}
          >
            {link.label}
          </LocalizedClientLink>
        </li>
      ))}
    </ul>
  </div>
)

const ServiceHighlights = () => {
  const highlights = [
    {
      title: t("footer.serviceHighlights.originalProducts.title"),
      description: t("footer.serviceHighlights.originalProducts.description"),
      icon: <Package size="22" />,
    },
    {
      title: t("footer.serviceHighlights.easyReturn.title"),
      description: t("footer.serviceHighlights.easyReturn.description"),
      icon: <Refresh size="22" />,
    },
    {
      title: t("footer.serviceHighlights.carefulPackaging.title"),
      description: t("footer.serviceHighlights.carefulPackaging.description"),
      icon: <Package size="22" />,
    },
    {
      title: t("footer.serviceHighlights.fastShipping.title"),
      description: t("footer.serviceHighlights.fastShipping.description"),
      icon: <FastDelivery size="24" />,
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-3 border-b border-ui-border-base py-8 xsmall:grid-cols-2 small:grid-cols-4 small:gap-4">
      {highlights.map((highlight) => (
        <div
          key={highlight.title}
          className="flex items-start gap-x-3 rounded-2xl border border-ui-border-base bg-ui-bg-base p-4 shadow-sm"
        >
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ui-bg-subtle text-ui-fg-base"
            aria-hidden="true"
          >
            {highlight.icon}
          </span>
          <div className="flex flex-col gap-y-1">
            <h3 className="text-small leading-[1.3rem] font-medium text-ui-fg-base">
              {highlight.title}
            </h3>
            <p className="text-small-regular text-ui-fg-subtle">
              {highlight.description}
            </p>
          </div>
        </div>
      ))}
    </div>
  )
}

export default async function Footer() {
  const productCategories = await getFooterCategories()

  const companyLinks: FooterLink[] = [
    { href: "/", label: t("footer.links.company.home") },
    { href: "/categories", label: t("footer.links.company.categories") },
    { href: "/account", label: t("footer.links.company.account") },
    {
      href: "#footer-todo-about",
      label: t("footer.links.company.aboutPlaceholder"),
      isPlaceholder: true,
    },
  ]

  const supportLinks: FooterLink[] = [
    { href: "/cart", label: t("footer.links.support.cart") },
    {
      href: "#footer-todo-faq",
      label: t("footer.links.support.faqPlaceholder"),
      isPlaceholder: true,
    },
    {
      href: "#footer-todo-shipping",
      label: t("footer.links.support.shippingPlaceholder"),
      isPlaceholder: true,
    },
    {
      href: "#footer-todo-returns",
      label: t("footer.links.support.returnsPlaceholder"),
      isPlaceholder: true,
    },
  ]

  const categoryLinks: FooterLink[] = productCategories.length
    ? productCategories.map((category) => ({
        href: `/categories/${category.handle}`,
        label: category.name,
      }))
    : [{ href: "/categories", label: t("footer.links.categories.allProducts") }]

  const sections: FooterSection[] = [
    {
      title: t("footer.company"),
      links: companyLinks,
    },
    {
      title: t("footer.help"),
      links: supportLinks,
    },
    {
      title: t("footer.categories"),
      links: categoryLinks,
      testId: "footer-categories",
    },
  ]

  return (
    <footer className="w-full border-t border-ui-border-base bg-ui-bg-subtle/40">
      <div className="content-container flex w-full flex-col">
        <ServiceHighlights />

        <div className="grid gap-10 py-10 small:grid-cols-[1.15fr_2fr] small:gap-12 small:py-14">
          <div className="flex flex-col gap-y-5">
            <LocalizedClientLink
              href="/"
              className="text-lg leading-5 font-medium flex items-center gap-x-3 text-ui-fg-base transition-colors hover:text-ui-fg-subtle"
              aria-label={t("brand.name")}
            >
              <span
                className="flex h-12 w-12 items-center justify-center rounded-full bg-ui-bg-base text-2xl shadow-sm"
                aria-hidden="true"
              >
                🐾
              </span>
              <span className="uppercase">{t("brand.name")}</span>
            </LocalizedClientLink>

            <Text className="max-w-md text-base-regular text-ui-fg-subtle">
              {t("footer.description")}
            </Text>

            <div
              id="footer-contact"
              className="flex flex-col gap-y-3 rounded-2xl border border-ui-border-base bg-ui-bg-base p-4 text-small-regular text-ui-fg-subtle"
            >
              <div className="flex items-start gap-x-3">
                <MapPin size="18" aria-hidden="true" />
                <div className="flex flex-col gap-y-1">
                  <span className="text-small leading-[1.3rem] font-medium text-ui-fg-base">
                    {t("footer.contact.title")}
                  </span>
                  <span>{t("footer.contact.addressPlaceholder")}</span>
                </div>
              </div>
              <div className="grid gap-y-2 border-t border-ui-border-base pt-3">
                <span>{t("footer.contact.phonePlaceholder")}</span>
                <span>{t("footer.contact.emailPlaceholder")}</span>
                <span>{t("footer.contact.hoursPlaceholder")}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-8 xsmall:grid-cols-2 medium:grid-cols-4">
            {sections.map((section) => (
              <FooterLinkList key={section.title} section={section} />
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-ui-border-base py-5 text-small-regular text-ui-fg-muted small:flex-row small:items-center small:justify-between">
          <Text className="text-small leading-5 font-normal">
            {t("footer.copyright", {
              year: new Date().getFullYear(),
            })}
          </Text>
          <Text className="text-small leading-5 font-normal">
            {t("footer.bottomNote")}
          </Text>
        </div>
      </div>
    </footer>
  )
}
