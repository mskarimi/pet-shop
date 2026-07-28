import Image from "next/image"
import Link from "next/link"

import { Badge } from "@components/ui"
import { formatBlogDate, readingTime } from "@lib/blog/format"
import type { Article } from "@lib/strapi/types"

export function ArticleCard({
  article,
  labels,
  variant = "default",
}: {
  article: Article
  labels: { readMore: string; minute: string }
  variant?: "default" | "listing" | "related"
}) {
  const date = formatBlogDate(article.publishedAt)
  const isListing = variant === "listing"
  const isRelated = variant === "related"
  const hasMetadata = Boolean(date || article.blocks)
  return (
    <article
      className={
        isListing
          ? "group h-full overflow-hidden rounded-large border border-border bg-card shadow-sm transition-[border-color,box-shadow] duration-200 hover:border-primary/50 hover:shadow-md motion-reduce:transition-none"
          : "group overflow-hidden rounded-large border border-border bg-card shadow-sm transition-shadow hover:shadow-md"
      }
    >
      <Link
        href={`/blog/${article.slug}`}
        className={
          isListing
            ? "flex h-full flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            : isRelated
              ? "block h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              : "block h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        }
      >
        <div className="relative aspect-[16/9] bg-muted">
          {article.cover ? (
            <Image
              src={article.cover.url}
              alt={article.cover.alternativeText || article.title}
              fill
              sizes={
                isRelated
                  ? "(min-width: 1024px) 300px, (min-width: 512px) 50vw, 100vw"
                  : "(min-width: 1024px) 33vw, (min-width: 512px) 50vw, 100vw"
              }
              className={
                isListing
                  ? "object-cover transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transform-none motion-reduce:transition-none"
                  : isRelated
                    ? "object-cover transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transform-none motion-reduce:transition-none"
                    : "object-cover transition-transform duration-300 group-hover:scale-[1.02]"
              }
            />
          ) : (
            <div aria-hidden="true" className="h-full w-full bg-muted" />
          )}
        </div>
        <div
          className={
            isListing || isRelated ? "flex h-full flex-col p-5" : "p-5"
          }
        >
          <div>
            <Badge variant="emerald">{article.category.name}</Badge>
          </div>
          {isListing || isRelated ? (
            <h3
              className={
                isRelated
                  ? "mt-3 line-clamp-2 text-lg font-black leading-8 text-foreground"
                  : "mt-3 line-clamp-2 text-lg font-black leading-8 text-foreground small:text-xl"
              }
            >
              {article.title}
            </h3>
          ) : (
            <h2 className="mt-3 line-clamp-2 text-xl font-black leading-8 text-foreground">
              {article.title}
            </h2>
          )}
          <p className="mt-2 line-clamp-2 text-sm leading-7 text-muted-foreground">
            {article.description}
          </p>
          {(!isListing || hasMetadata) && (
            <div
              className={
                isListing
                  ? "mt-5 flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-4 text-xs text-muted-foreground"
                  : "mt-4 flex items-center justify-between gap-3 text-xs text-muted-foreground"
              }
            >
              {isListing ? (
                date ? (
                  <time dateTime={article.publishedAt || undefined}>
                    {date}
                  </time>
                ) : null
              ) : (
                <span>{date}</span>
              )}
              {article.blocks ? (
                <span>
                  {readingTime(article.blocks)} {labels.minute}
                </span>
              ) : null}
            </div>
          )}
          <span
            className={
              isListing || isRelated
                ? "mt-auto inline-flex items-center pt-5 text-sm font-bold text-primary"
                : "mt-5 inline-block text-sm font-bold text-primary"
            }
          >
            {labels.readMore}
          </span>
        </div>
      </Link>
    </article>
  )
}
