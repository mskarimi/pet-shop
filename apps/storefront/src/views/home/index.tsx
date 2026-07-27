import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { HttpTypes } from "@medusajs/types"
import { getStoreRequestHeaders } from "@lib/data/cookies"
import { createQueryClient } from "@lib/react-query"
import {
  homeCategoriesQueryOptions,
  homeNewestProductsQueryOptions,
} from "@queries/home"

import { HomeContent } from "./home-content"
import { CheckoutCapabilities } from "./sections/checkout-capabilities"
import { HomeFaqSection } from "./sections/home-faq-section"
import { HomepageBlogSection } from "./sections/homepage-blog-section"
import { mergeHomepageArticles } from "@lib/blog/homepage-articles"
import {
  listMostViewedHomepageArticles,
  listNewestHomepageArticles,
} from "@lib/strapi/client"
import { t } from "@lib/i18n"
import type { Article } from "@lib/strapi/types"

const getHomepageArticles = async (): Promise<Article[]> => {
  const [newest, popular] = await Promise.allSettled([
    listNewestHomepageArticles(),
    listMostViewedHomepageArticles(),
  ])

  if (newest.status === "rejected") {
    console.error("Unable to load newest homepage blog articles", newest.reason)
  }
  if (popular.status === "rejected") {
    console.error("Unable to load popular homepage blog articles", popular.reason)
  }

  return mergeHomepageArticles(
    newest.status === "fulfilled" ? newest.value : [],
    popular.status === "fulfilled" ? popular.value : [],
  )
}

export async function HomeView({
  countryCode: _countryCode,
  region,
}: {
  countryCode: string
  region: HttpTypes.StoreRegion
}) {
  const queryClient = createQueryClient()
  const headers = await getStoreRequestHeaders()
  const categoryOptions = homeCategoriesQueryOptions()
  const productOptions = homeNewestProductsQueryOptions(region.id, { headers })
  const homepageArticlesPromise = getHomepageArticles()

  await Promise.allSettled([
    queryClient.fetchQuery(categoryOptions),
    queryClient.fetchQuery(productOptions),
  ])

  const homepageArticles = await homepageArticlesPromise

  return (
    <div className="min-h-screen bg-background pb-20 small:pb-0">
      <HydrationBoundary state={dehydrate(queryClient)}>
        <HomeContent regionId={region.id} />
      </HydrationBoundary>
      <HomepageBlogSection
        articles={homepageArticles}
        labels={{
          title: t("home.blog.title"),
          description: t("home.blog.description"),
          viewAll: t("home.blog.viewAll"),
          readMore: t("blog.readMore"),
          minute: t("blog.minute"),
        }}
      />
      <HomeFaqSection />
      <CheckoutCapabilities />
    </div>
  )
}
