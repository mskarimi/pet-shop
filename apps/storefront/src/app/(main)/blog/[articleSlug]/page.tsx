import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { getArticle, relatedArticles } from "@lib/strapi/client"
import { createQueryClient } from "@lib/react-query"
import { blogArticleQueryOptions } from "@queries/blog"
import { getBaseURL } from "@lib/util/env"
import { t } from "@lib/i18n"
import { BlogArticle } from "@views/blog/article"

type Props = { params: Promise<{ articleSlug: string }> }
const labels = () => ({
  blog: t("blog.title"),
  readMore: t("blog.readMore"),
  minute: t("blog.minute"),
  related: t("blog.related"),
  back: t("blog.back"),
  by: t("blog.by"),
})
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { articleSlug } = await params
  const article = await getArticle(articleSlug)
  if (!article) notFound()
  const title = article.seo?.metaTitle || article.title
  const description = article.seo?.metaDescription || article.description
  const image = article.seo?.shareImage?.url || article.cover?.url
  return {
    title,
    description,
    alternates: {
      canonical:
        article.seo?.canonicalUrl || `${getBaseURL()}/blog/${article.slug}`,
    },
    robots: article.seo?.noIndex ? { index: false, follow: false } : undefined,
    openGraph: {
      type: "article",
      title,
      description,
      url: `/blog/${article.slug}`,
      publishedTime: article.publishedAt || undefined,
      modifiedTime: article.updatedAt || undefined,
      authors: article.author ? [article.author.name] : undefined,
      images: image ? [image] : [],
    },
    twitter: { card: image ? "summary_large_image" : "summary" },
  }
}
export default async function ArticlePage({ params }: Props) {
  const { articleSlug } = await params
  const article = await getArticle(articleSlug)
  if (!article) notFound()
  const related = await relatedArticles(article)
  const queryClient = createQueryClient()
  queryClient.setQueryData(blogArticleQueryOptions(article.slug).queryKey, {
    article,
    related,
  })
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <BlogArticle article={article} related={related} labels={labels()} />
    </HydrationBoundary>
  )
}
