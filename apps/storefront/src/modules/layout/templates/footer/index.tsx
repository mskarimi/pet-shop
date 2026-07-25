import { t } from "@lib/i18n"

import { FooterBottomBar } from "./footer-bottom-bar"
import { FooterBrandContact } from "./footer-brand-contact"
import {
  FooterLinkList,
  type FooterLink,
  type FooterSection,
} from "./footer-link-list"
import { ServiceHighlights } from "./service-highlights"

export default async function Footer() {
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

  const sections: FooterSection[] = [
    { title: t("footer.company"), links: companyLinks },
    { title: t("footer.help"), links: supportLinks },
  ]

  return (
    <footer className="w-full border-t border-border bg-muted/50">
      <div className="content-container flex w-full flex-col">
        <ServiceHighlights />

        <div className="grid gap-10 py-10 small:grid-cols-[1.15fr_2fr] small:gap-12 small:py-14">
          <FooterBrandContact />

          <div className="grid grid-cols-1 gap-8 xsmall:grid-cols-2 medium:grid-cols-4">
            {sections.map((section) => (
              <FooterLinkList key={section.title} section={section} />
            ))}
          </div>
        </div>

        <FooterBottomBar />
      </div>
    </footer>
  )
}
