import type { Metadata } from "next"

import { t } from "@lib/i18n"
import { getReturnPageOrNull } from "@lib/strapi/site-pages"
import { getBaseURL } from "@lib/util/env"
import { ReturnPolicyPage } from "@views/policies/return-policy-page"

export async function generateMetadata(): Promise<Metadata> {
  const page = await getReturnPageOrNull()
  const title = page?.seo?.metaTitle ?? t("metadata.returnPolicy.title")
  const description =
    page?.seo?.metaDescription ?? t("metadata.returnPolicy.description")
  const image = page?.seo?.shareImage?.url
  return {
    title,
    description,
    alternates: {
      canonical: page?.seo?.canonicalUrl ?? `${getBaseURL()}/returned`,
    },
    robots: page?.seo?.noIndex ? { index: false, follow: false } : undefined,
    openGraph: {
      title,
      description,
      url: "/returned",
      images: image ? [image] : [],
    },
    twitter: { card: image ? "summary_large_image" : "summary" },
  }
}

export default async function ReturnsPage() {
  return <ReturnPolicyPage content={await getReturnPageOrNull()} />
}
