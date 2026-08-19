import { Metadata } from "next"

import { IRAN_COUNTRY_CODE } from "@lib/constants"
import { getIranRegion } from "@lib/data/regions"
import { t } from "@lib/i18n"
import { getHomePageOrNull } from "@lib/strapi/site-pages"
import { getBaseURL } from "@lib/util/env"
import { HomeView } from "@views/home"

export async function generateMetadata(): Promise<Metadata> {
  const page = await getHomePageOrNull()
  const title = page?.seo?.metaTitle ?? t("metadata.home.title")
  const description =
    page?.seo?.metaDescription ?? t("metadata.home.description")
  const image = page?.seo?.shareImage?.url
  return {
    title,
    description,
    alternates: { canonical: page?.seo?.canonicalUrl ?? getBaseURL() },
    robots: page?.seo?.noIndex ? { index: false, follow: false } : undefined,
    openGraph: { title, description, url: "/", images: image ? [image] : [] },
    twitter: { card: image ? "summary_large_image" : "summary" },
  }
}

// The commerce region is resolved from Medusa at request time. Keeping this
// route dynamic lets the production image build without a reachable backend.
export const dynamic = "force-dynamic"

export default async function Home() {
  const region = await getIranRegion()

  if (!region) {
    return null
  }

  return <HomeView countryCode={IRAN_COUNTRY_CODE} region={region} />
}
