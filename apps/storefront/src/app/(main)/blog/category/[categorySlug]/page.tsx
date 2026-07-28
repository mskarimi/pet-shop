import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { normalizePage } from "@lib/blog/format"
import { createQueryClient } from "@lib/react-query"
import { getCategory, listCategoryArticles } from "@lib/strapi/client"
import { blogCategoryQueryOptions } from "@queries/blog"
import { getBaseURL } from "@lib/util/env"
import { t } from "@lib/i18n"
import { BlogCategory } from "@views/blog/category"

type Props = {
  params: Promise<{ categorySlug: string }>
  searchParams: Promise<{ page?: string }>
}
const labels = () => ({
  blog: t("blog.title"),
  articles: t("blog.articles"),
  emptyTitle: t("blog.emptyCategoryTitle"),
  emptyAction: t("blog.emptyAction"),
  empty: t("blog.emptyCategory"),
  readMore: t("blog.readMore"),
  minute: t("blog.minute"),
  previous: t("blog.previous"),
  next: t("blog.next"),
  page: t("blog.page"),
  of: t("blog.of"),
})
export async function generateMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const [{ categorySlug }, { page: rawPage }] = await Promise.all([
    params,
    searchParams,
  ])
  const category = await getCategory(categorySlug)
  if (!category) notFound()
  const page = normalizePage(rawPage)
  const title =
    category.seo?.metaTitle ||
    t("metadata.blog.categoryTitle", { title: category.name })
  const description =
    category.seo?.metaDescription ||
    category.description ||
    t("metadata.blog.categoryDescription", { title: category.name })
  const canonical =
    category.seo?.canonicalUrl ||
    `${getBaseURL()}/blog/category/${category.slug}${page > 1 ? `?page=${page}` : ""}`
  return {
    title,
    description,
    alternates: { canonical },
    robots: category.seo?.noIndex ? { index: false, follow: false } : undefined,
    openGraph: {
      title,
      description,
      images: category.seo?.shareImage?.url
        ? [category.seo.shareImage.url]
        : [],
    },
  }
}
export default async function BlogCategoryPage({
  params,
  searchParams,
}: Props) {
  const [{ categorySlug }, { page: rawPage }] = await Promise.all([
    params,
    searchParams,
  ])
  const category = await getCategory(categorySlug)
  if (!category) notFound()
  const page = normalizePage(rawPage)
  const articles = await listCategoryArticles(category.slug, page)
  const queryClient = createQueryClient()
  queryClient.setQueryData(blogCategoryQueryOptions(category.slug, page).queryKey, {
    category,
    articles,
  })
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <BlogCategory category={category} page={page} labels={labels()} />
    </HydrationBoundary>
  )
}
