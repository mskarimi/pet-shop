"use client"

import { Heading } from "@components/ui"
import { useBlogArticleQuery } from "@queries/blog"
import type { Article } from "@lib/strapi/types"

import { ArticleCard } from "./article-card"

export function BlogArticleRelatedQueryContent({
  slug,
  related,
  labels,
}: {
  slug: string
  related: Article[]
  labels: { related: string; readMore: string; minute: string }
}) {
  const { data } = useBlogArticleQuery(slug)
  const currentRelated = data?.related ?? related

  if (!currentRelated.length) return null

  return (
    <section className="mt-14 border-t border-border pt-10 small:mt-16 small:pt-12">
      <Heading level="h2" className="text-2xl leading-9 small:text-3xl">
        {labels.related}
      </Heading>
      <div className="mt-6 grid gap-5 xsmall:grid-cols-2 small:grid-cols-3 small:gap-6">
        {currentRelated.map((item) => (
          <ArticleCard
            key={item.id}
            article={item}
            labels={labels}
            variant="related"
          />
        ))}
      </div>
    </section>
  )
}
