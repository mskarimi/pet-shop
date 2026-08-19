import type { MetadataRoute } from "next"

import { listCategories, listSitemapArticles } from "@lib/strapi/client"
import {
  getHomePageOrNull,
  getReturnPageOrNull,
  getShippingPageOrNull,
} from "@lib/strapi/site-pages"
import { getBaseURL } from "@lib/util/env"

const validDate = (value?: string | null) => {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.valueOf()) ? date : undefined
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = getBaseURL()
  const blogIndex: MetadataRoute.Sitemap[number] = {
    url: `${base}/blog`,
    changeFrequency: "weekly",
    priority: 0.7,
  }

  try {
    const [categories, first, home, shipping, returned] = await Promise.all([
      listCategories(),
      listSitemapArticles(),
      getHomePageOrNull(),
      getShippingPageOrNull(),
      getReturnPageOrNull(),
    ])
    const pages = await Promise.all(
      Array.from(
        { length: Math.max(0, first.pagination.pageCount - 1) },
        (_, index) => listSitemapArticles(index + 2),
      ),
    )

    return [
      blogIndex,
      ...(!home?.seo?.noIndex ? [{ url: base, priority: 1 }] : []),
      ...[
        { path: "/shipping", page: shipping },
        { path: "/returned", page: returned },
      ].flatMap(({ path, page }) =>
        page && !page.seo?.noIndex
          ? [
              {
                url: `${base}${path}`,
                lastModified: validDate(page.updatedAt),
                changeFrequency: "monthly" as const,
                priority: 0.5,
              },
            ]
          : [],
      ),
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
    // Do not index site-CMS routes while their noIndex state is unavailable.
    return [blogIndex]
  }
}
