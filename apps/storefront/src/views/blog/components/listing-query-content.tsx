"use client"

import { useBlogCategoryQuery, useBlogListingQuery } from "@queries/blog"

import {
  BlogArticleGrid,
  BlogCategoryNavigation,
  BlogEmptyState,
} from "./listing"
import { BlogPagination } from "./pagination"

type ListingLabels = {
  title: string
  allArticles: string
  articles: string
  emptyTitle: string
  empty: string
  readMore: string
  minute: string
  previous: string
  next: string
  page: string
  of: string
}

export function BlogListingQueryContent({
  page,
  labels,
}: {
  page: number
  labels: ListingLabels
}) {
  const { data } = useBlogListingQuery(page)
  if (!data) return null

  return (
    <>
      <BlogCategoryNavigation
        categories={data.categories}
        labels={{ title: labels.title, allArticles: labels.allArticles }}
      />
      {data.articles.data.length ? (
        <section aria-labelledby="blog-articles-heading" className="mt-10 small:mt-12">
          <h2 id="blog-articles-heading" className="text-xl font-black text-foreground small:text-2xl">
            {labels.articles}
          </h2>
          <BlogArticleGrid articles={data.articles.data} labels={labels} />
        </section>
      ) : (
        <BlogEmptyState title={labels.emptyTitle} description={labels.empty} />
      )}
      <BlogPagination
        pagination={data.articles.pagination}
        pathname="/blog"
        labels={labels}
      />
    </>
  )
}

type CategoryLabels = Omit<ListingLabels, "title" | "allArticles">

export function BlogCategoryQueryContent({
  slug,
  page,
  labels,
}: {
  slug: string
  page: number
  labels: CategoryLabels & { emptyAction: string }
}) {
  const { data } = useBlogCategoryQuery(slug, page)
  if (!data) return null

  return (
    <>
      {data.articles.data.length ? (
        <section aria-labelledby="category-articles-heading" className="mt-10 small:mt-12">
          <h2 id="category-articles-heading" className="text-xl font-black text-foreground small:text-2xl">
            {labels.articles}
          </h2>
          <BlogArticleGrid articles={data.articles.data} labels={labels} />
        </section>
      ) : (
        <BlogEmptyState
          title={labels.emptyTitle}
          description={labels.empty}
          actionLabel={labels.emptyAction}
          showAllArticlesLink
        />
      )}
      <BlogPagination
        pagination={data.articles.pagination}
        pathname={`/blog/category/${data.category.slug}`}
        labels={labels}
      />
    </>
  )
}
