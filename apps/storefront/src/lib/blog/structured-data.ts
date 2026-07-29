import type { Article, ArticleCategory } from "@lib/strapi/types"
import { getBaseURL } from "@lib/util/env"

const absolute = (path: string) => new URL(path, getBaseURL()).toString()
export const blogJsonLd = (name: string) => ({
  "@context": "https://schema.org",
  "@type": "Blog",
  name,
  url: absolute("/blog"),
})
export const breadcrumbJsonLd = (items: { name: string; path: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: items.map((item, index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: item.name,
    item: absolute(item.path),
  })),
})
export const articleJsonLd = (article: Article) => ({
  "@context": "https://schema.org",
  "@type": "BlogPosting",
  headline: article.title,
  description: article.description,
  url: absolute(`/blog/${article.slug}`),
  datePublished: article.publishedAt ?? undefined,
  dateModified: article.updatedAt ?? article.publishedAt ?? undefined,
  image: article.cover?.url ? [absolute(article.cover.url)] : undefined,
  author: article.author
    ? { "@type": "Person", name: article.author.name }
    : undefined,
  articleSection: article.category.name,
})
export const categoryJsonLd = (category: ArticleCategory, blogName: string) =>
  breadcrumbJsonLd([
    { name: blogName, path: "/blog" },
    { name: category.name, path: `/blog/category/${category.slug}` },
  ])
