import Image from "next/image"
import Link from "next/link"

import { Breadcrumb, Container, Heading } from "@components/ui"
import { articleJsonLd, breadcrumbJsonLd } from "@lib/blog/structured-data"
import { formatBlogDate, readingTime } from "@lib/blog/format"
import type { Article } from "@lib/strapi/types"
import { ArticleBody } from "./components/article-body"
import { ArticleCard } from "./components/article-card"
import { JsonLd } from "./components/json-ld"
import { ArticleViewTracker } from "./components/article-view-tracker"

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
      <article className="mt-7">
        <Link
          href={`/blog/category/${article.category.slug}`}
          className="text-sm font-bold text-primary underline underline-offset-4"
        >
          {article.category.name}
        </Link>
        <Heading level="h1" className="mt-4">
          {article.title}
        </Heading>
        <p className="mt-4 text-lg leading-8 text-muted-foreground">
          {article.description}
        </p>
        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
          <time dateTime={article.publishedAt || undefined}>{date}</time>
          <span>
            {readingTime(article.blocks)} {labels.minute}
          </span>
          {article.author ? (
            <span>
              {labels.by} {article.author.name}
            </span>
          ) : null}
        </div>
        {article.cover ? (
          <Image
            src={article.cover.url}
            alt={article.cover.alternativeText || article.title}
            width={article.cover.width || 1200}
            height={article.cover.height || 675}
            priority
            className="mt-8 h-auto w-full rounded-large object-cover"
          />
        ) : null}
        <div className="mt-8">
          <ArticleBody blocks={article.blocks || []} />
        </div>
      </article>
      <Link
        href="/blog"
        className="mt-10 inline-block text-sm font-bold text-primary underline underline-offset-4"
      >
        {labels.back}
      </Link>
      {related.length ? (
        <section className="mt-14 border-t border-border pt-10">
          <Heading level="h2">{labels.related}</Heading>
          <div className="mt-6 grid gap-5 xsmall:grid-cols-2">
            {related.map((item) => (
              <ArticleCard key={item.id} article={item} labels={labels} />
            ))}
          </div>
        </section>
      ) : null}
    </Container>
  )
}
