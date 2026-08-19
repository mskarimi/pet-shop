import { Container } from "@components/ui"
import { t } from "@lib/i18n"
import type { HomePage } from "@lib/strapi/types"

import { HomeFaqAccordion, type FaqItem } from "./home-faq-accordion"

const faqItems: FaqItem[] = [
  {
    id: "used-product",
    question: t("home.faq.items.usedProduct.question"),
    answer: t("home.faq.items.usedProduct.answer"),
  },
  {
    id: "return-shipping-cost",
    question: t("home.faq.items.returnShippingCost.question"),
    answer: t("home.faq.items.returnShippingCost.answer"),
  },
  {
    id: "refund-time",
    question: t("home.faq.items.refundTime.question"),
    answer: t("home.faq.items.refundTime.answer"),
  },
  {
    id: "wrong-product",
    question: t("home.faq.items.wrongProduct.question"),
    answer: t("home.faq.items.wrongProduct.answer"),
  },
]

export function HomeFaqSection({ homePage }: { homePage?: HomePage | null }) {
  const items = homePage?.faqs.length
    ? homePage.faqs.map(({ id, question, answer }) => ({
        id,
        question,
        answer,
      }))
    : faqItems

  return (
    <section className="py-8 small:py-12" aria-labelledby="home-faq-title">
      <Container>
        <div className="grid gap-4 small:grid-cols-12 small:gap-6">
          <div className="rounded-large border border-primary bg-primary p-6 text-primary-foreground small:col-span-5 small:p-8">
            <h2
              id="home-faq-title"
              className="text-2xl-semi small:text-3xl-semi"
            >
              {homePage?.faqSection?.title ?? t("home.faq.title")}
            </h2>
            <p className="mt-3 max-w-md text-base-regular leading-7 text-primary-foreground/85">
              {homePage?.faqSection?.description ?? t("home.faq.description")}
            </p>
          </div>
          <div className="small:col-span-7">
            <HomeFaqAccordion items={items} />
          </div>
        </div>
      </Container>
    </section>
  )
}
