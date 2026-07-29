import type { MetadataRoute } from "next"

import { listCategories, listSitemapArticles } from "@lib/strapi/client"
import { getBaseURL } from "@lib/util/env"

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = getBaseURL()
  const blogIndex: MetadataRoute.Sitemap[number] = {
    url: `${base}/blog`,
    changeFrequency: "weekly",
    priority: 0.7,
  }

  try {
    const [categories, first] = await Promise.all([
      listCategories(),
      listSitemapArticles(),
    ])
    const pages = await Promise.all(
      Array.from(
        { length: Math.max(0, first.pagination.pageCount - 1) },
        (_, index) => listSitemapArticles(index + 2),
      ),
    )

    return [
      blogIndex,
      ...categories
        .filter((category) => !category.seo?.noIndex)
        .map((category) => ({
          url: `${base}/blog/category/${category.slug}`,
          lastModified: category.updatedAt
            ? new Date(category.updatedAt)
            : undefined,
          changeFrequency: "weekly" as const,
          priority: 0.6,
        })),
      ...[first, ...pages]
        .flatMap((result) => result.data)
        .filter((article) => !article.seo?.noIndex)
        .map((article) => ({
          url: `${base}/blog/${article.slug}`,
          lastModified: article.updatedAt
            ? new Date(article.updatedAt)
            : article.publishedAt
              ? new Date(article.publishedAt)
              : undefined,
          changeFrequency: "monthly" as const,
          priority: 0.8,
        })),
    ]
  } catch {
    return [blogIndex]
  }
}
