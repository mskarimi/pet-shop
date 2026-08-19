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
import { t } from "@lib/i18n"
import { getHomepageArticles } from "@lib/strapi/homepage"
import { getHomePageOrNull } from "@lib/strapi/site-pages"
import { homepageBlogQueryOptions } from "@queries/blog"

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
  const homePagePromise = getHomePageOrNull()

  await Promise.allSettled([
    queryClient.fetchQuery(categoryOptions),
    queryClient.fetchQuery(productOptions),
  ])

  const [homepageArticles, homePage] = await Promise.all([
    homepageArticlesPromise,
    homePagePromise,
  ])
  queryClient.setQueryData(
    homepageBlogQueryOptions().queryKey,
    homepageArticles,
  )

  return (
    <div className="min-h-screen bg-background pb-20 small:pb-0">
      <HydrationBoundary state={dehydrate(queryClient)}>
        <HomeContent regionId={region.id} hero={homePage?.hero} />
        <HomepageBlogSection
          labels={{
            title: t("home.blog.title"),
            description: t("home.blog.description"),
            viewAll: t("home.blog.viewAll"),
            readMore: t("blog.readMore"),
            minute: t("blog.minute"),
          }}
        />
      </HydrationBoundary>
      <HomeFaqSection homePage={homePage} />
      <CheckoutCapabilities />
    </div>
  )
}
