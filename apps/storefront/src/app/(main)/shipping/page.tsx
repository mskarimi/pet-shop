import type { Metadata } from "next"

import { t } from "@lib/i18n"
import { getShippingPageOrNull } from "@lib/strapi/site-pages"
import { getBaseURL } from "@lib/util/env"
import { ShippingMethodsPage } from "@views/policies/shipping-methods-page"

export async function generateMetadata(): Promise<Metadata> {
  const page = await getShippingPageOrNull()
  const title = page?.seo?.metaTitle ?? t("metadata.shippingMethods.title")
  const description =
    page?.seo?.metaDescription ?? t("metadata.shippingMethods.description")
  const image = page?.seo?.shareImage?.url
  return {
    title,
    description,
    alternates: {
      canonical: page?.seo?.canonicalUrl ?? `${getBaseURL()}/shipping`,
    },
    robots: page?.seo?.noIndex ? { index: false, follow: false } : undefined,
    openGraph: {
      title,
      description,
      url: "/shipping",
      images: image ? [image] : [],
    },
    twitter: { card: image ? "summary_large_image" : "summary" },
  }
}

export default async function ShippingPage() {
  return <ShippingMethodsPage content={await getShippingPageOrNull()} />
}
