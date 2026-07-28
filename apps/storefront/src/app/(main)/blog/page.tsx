import type { Metadata } from "next"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { normalizePage } from "@lib/blog/format"
import { createQueryClient } from "@lib/react-query"
import { listArticles, listCategories } from "@lib/strapi/client"
import { blogListingQueryOptions } from "@queries/blog"
import { getBaseURL } from "@lib/util/env"
import { t } from "@lib/i18n"
import Blog from "@views/blog"

type Props = { searchParams: Promise<{ page?: string }> }
const labels = () => ({
  title: t("blog.title"),
  description: t("blog.description"),
  listingTitle: t("blog.listingTitle"),
  listingDescription: t("blog.listingDescription"),
  allArticles: t("blog.allArticles"),
  articles: t("blog.articles"),
  emptyTitle: t("blog.emptyTitle"),
  empty: t("blog.empty"),
  readMore: t("blog.readMore"),
  minute: t("blog.minute"),
  previous: t("blog.previous"),
  next: t("blog.next"),
  page: t("blog.page"),
  of: t("blog.of"),
})
export async function generateMetadata({
  searchParams,
}: Props): Promise<Metadata> {
  const page = normalizePage((await searchParams).page)
  const title = t("metadata.blog.title")
  return {
    title,
    description: t("metadata.blog.description"),
    alternates: {
      canonical: page > 1 ? `${getBaseURL()}/blog?page=${page}` : "/blog",
    },
    openGraph: {
      title,
      description: t("metadata.blog.description"),
      type: "website",
    },
  }
}
export default async function BlogPage({ searchParams }: Props) {
  const page = normalizePage((await searchParams).page)
  const [articles, categories] = await Promise.all([
    listArticles(page),
    listCategories(),
  ])
  const queryClient = createQueryClient()
  queryClient.setQueryData(blogListingQueryOptions(page).queryKey, {
    articles,
    categories,
  })
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <Blog page={page} labels={labels()} />
    </HydrationBoundary>
  )
}
