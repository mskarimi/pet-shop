import Image from "next/image"
import Link from "next/link"

import { Badge } from "@components/ui"
import { formatBlogDate, readingTime } from "@lib/blog/format"
import type { Article } from "@lib/strapi/types"

export function ArticleCard({
  article,
  labels,
}: {
  article: Article
  labels: { readMore: string; minute: string }
}) {
  const date = formatBlogDate(article.publishedAt)
  return (
    <article className="group overflow-hidden rounded-large border border-border bg-card shadow-sm transition-shadow hover:shadow-md">
      <Link
        href={`/blog/${article.slug}`}
        className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <div className="relative aspect-[16/9] bg-muted">
          {article.cover ? (
            <Image
              src={article.cover.url}
              alt={article.cover.alternativeText || article.title}
              fill
              sizes="(min-width: 1024px) 33vw, (min-width: 512px) 50vw, 100vw"
              className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
          ) : (
            <div aria-hidden="true" className="h-full w-full bg-muted" />
          )}
        </div>
        <div className="p-5">
          <Badge variant="emerald">{article.category.name}</Badge>
          <h2 className="mt-3 line-clamp-2 text-xl font-black leading-8 text-foreground">
            {article.title}
          </h2>
          <p className="mt-2 line-clamp-2 text-sm leading-7 text-muted-foreground">
            {article.description}
          </p>
          <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted-foreground">
            <span>{date}</span>
            {article.blocks ? (
              <span>
                {readingTime(article.blocks)} {labels.minute}
              </span>
            ) : null}
          </div>
          <span className="mt-5 inline-block text-sm font-bold text-primary">
            {labels.readMore}
          </span>
        </div>
      </Link>
    </article>
  )
}
