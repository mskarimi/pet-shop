import Link from "next/link"

import { Heading } from "@components/ui"
import type { Article, ArticleCategory } from "@lib/strapi/types"
import { ArticleCard } from "./article-card"

type ArticleCardLabels = { readMore: string; minute: string }

export function BlogListingHeader({
  title,
  description,
}: {
  title: string
  description?: string | null
}) {
  return (
    <header className="relative overflow-hidden rounded-large border border-border bg-muted px-5 py-7 small:px-8 small:py-8">
      <span
        aria-hidden="true"
        className="absolute -end-7 -top-8 size-28 rounded-full border-[14px] border-accent/70"
      />
      <span
        aria-hidden="true"
        className="absolute bottom-5 end-20 size-3 rounded-full bg-primary/20"
      />
      <div className="relative max-w-2xl">
        <Heading level="h1" className="text-3xl leading-tight small:text-4xl">
          {title}
        </Heading>
        {description ? (
          <p className="mt-3 max-w-xl text-sm leading-7 text-muted-foreground small:text-base">
            {description}
          </p>
        ) : null}
      </div>
    </header>
  )
}

export function BlogCategoryNavigation({
  categories,
  labels,
}: {
  categories: ArticleCategory[]
  labels: { title: string; allArticles: string }
}) {
  if (!categories.length) return null

  return (
    <nav aria-label={labels.title} className="mt-6">
      <div className="no-scrollbar -mx-4 overflow-x-auto px-4 py-1 xsmall:-mx-6 xsmall:px-6 small:mx-0 small:overflow-visible small:px-0">
        <div className="flex w-max gap-2 small:w-auto small:flex-wrap">
          <Link
            href="/blog"
            aria-current="page"
            className="inline-flex min-h-11 items-center whitespace-nowrap rounded-full border border-primary bg-primary px-4 text-sm font-bold text-primary-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {labels.allArticles}
          </Link>
          {categories.map((category) => {
            return (
              <Link
                key={category.id}
                href={`/blog/category/${category.slug}`}
                className="inline-flex min-h-11 items-center whitespace-nowrap rounded-full border border-border bg-card px-4 text-sm font-bold text-foreground transition-colors hover:border-primary hover:bg-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {category.name}
              </Link>
            )
          })}
        </div>
      </div>
    </nav>
  )
}

export function BlogArticleGrid({
  articles,
  labels,
}: {
  articles: Article[]
  labels: ArticleCardLabels
}) {
  return (
    <ul className="mt-7 grid gap-5 xsmall:grid-cols-2 small:mt-8 small:grid-cols-3 small:gap-6">
      {articles.map((article) => (
        <li key={article.id} className="min-w-0">
          <ArticleCard article={article} labels={labels} variant="listing" />
        </li>
      ))}
    </ul>
  )
}

export function BlogEmptyState({
  title,
  description,
  actionLabel,
  showAllArticlesLink = false,
}: {
  title: string
  description: string
  actionLabel?: string
  showAllArticlesLink?: boolean
}) {
  return (
    <section className="mt-7 rounded-large border border-dashed border-border bg-muted px-5 py-10 text-center small:mt-8 small:px-8">
      <span
        aria-hidden="true"
        className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-lg text-accent-foreground"
      >
        •
      </span>
      <Heading level="h2" className="mt-4 text-xl small:text-2xl">
        {title}
      </Heading>
      <p className="mx-auto mt-2 max-w-md text-sm leading-7 text-muted-foreground">
        {description}
      </p>
      {showAllArticlesLink && actionLabel ? (
        <Link
          href="/blog"
          className="mt-5 inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 text-sm font-bold text-primary transition-colors hover:border-primary hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {actionLabel}
        </Link>
      ) : null}
    </section>
  )
}
