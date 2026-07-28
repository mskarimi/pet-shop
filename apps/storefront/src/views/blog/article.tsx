import Image from "next/image"
import Link from "next/link"
import { Calendar, Clock, User } from "@medusajs/icons"

import { Badge, Breadcrumb, Container, Heading } from "@components/ui"
import { articleJsonLd, breadcrumbJsonLd } from "@lib/blog/structured-data"
import { formatBlogDate, readingTime } from "@lib/blog/format"
import type { Article } from "@lib/strapi/types"
import { ArticleBody } from "./components/article-body"
import { JsonLd } from "./components/json-ld"
import { ArticleViewTracker } from "./components/article-view-tracker"
import { BlogArticleRelatedQueryContent } from "./components/article-related-query-content"

export function BlogArticle({
  article,
  related,
  labels,
}: {
  article: Article
  related: Article[]
  labels: Record<
    "blog" | "readMore" | "minute" | "related" | "back" | "by",
    string
  >
}) {
  const date = formatBlogDate(article.publishedAt)
  return (
    <Container size="narrow" className="py-8 small:py-12">
      <ArticleViewTracker articleId={article.id} />
      <JsonLd data={articleJsonLd(article)} />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: labels.blog, path: "/blog" },
          {
            name: article.category.name,
            path: `/blog/category/${article.category.slug}`,
          },
          { name: article.title, path: `/blog/${article.slug}` },
        ])}
      />
      <Breadcrumb
        ariaLabel={labels.blog}
        items={[
          { label: labels.blog, href: "/blog" },
          {
            label: article.category.name,
            href: `/blog/category/${article.category.slug}`,
          },
          { label: article.title, current: true },
        ]}
      />
      <article className="mt-7 small:mt-9">
        <Link
          href={`/blog/category/${article.category.slug}`}
          className="inline-flex rounded-full transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <Badge variant="emerald">{article.category.name}</Badge>
        </Link>
        <header className="mt-4 max-w-4xl">
          <Heading
            level="h1"
            className="text-3xl leading-[1.55] small:text-5xl small:leading-[1.45]"
          >
            {article.title}
          </Heading>
          {article.description ? (
            <p className="mt-4 max-w-3xl text-base leading-8 text-muted-foreground small:mt-5 small:text-lg small:leading-9">
              {article.description}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground small:mt-6">
            {date ? (
              <time
                dateTime={article.publishedAt || undefined}
                className="inline-flex items-center gap-1.5"
              >
                <Calendar className="size-4 shrink-0" aria-hidden="true" />
                {date}
              </time>
            ) : null}
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-4 shrink-0" aria-hidden="true" />
              {readingTime(article.blocks)} {labels.minute}
            </span>
            {article.author ? (
              <span className="inline-flex items-center gap-1.5">
                <User className="size-4 shrink-0" aria-hidden="true" />
                {labels.by} {article.author.name}
              </span>
            ) : null}
          </div>
        </header>
        {article.cover ? (
          <figure className="relative mt-8 aspect-[16/10] overflow-hidden rounded-large border border-border bg-muted shadow-sm small:mt-10 small:aspect-[16/8]">
            <Image
              src={article.cover.url}
              alt={article.cover.alternativeText || article.title}
              fill
              priority
              sizes="(min-width: 1024px) 960px, 100vw"
              className="object-contain"
            />
          </figure>
        ) : null}
        <div className="mx-auto mt-9 max-w-3xl small:mt-12">
          <ArticleBody blocks={article.blocks || []} />
        </div>
      </article>
      <div className="mx-auto max-w-3xl">
        <Link
          href="/blog"
          className="mt-10 inline-flex min-h-11 items-center rounded-full border border-border bg-card px-5 text-sm font-bold text-primary transition-colors hover:border-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 small:mt-12"
        >
          {labels.back}
        </Link>
      </div>
      <BlogArticleRelatedQueryContent
        slug={article.slug}
        related={related}
        labels={labels}
      />
    </Container>
  )
}
