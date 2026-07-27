"use client"

import Link from "next/link"

import { Container, Heading } from "@components/ui"
import { useHomepageBlogQuery } from "@queries/blog"
import { ArticleCard } from "@views/blog/components/article-card"

export function HomepageBlogSection({
  labels,
}: {
  labels: {
    title: string
    description: string
    viewAll: string
    readMore: string
    minute: string
  }
}) {
  const { data: articles = [] } = useHomepageBlogQuery()

  if (!articles.length) return null

  return (
    <section aria-labelledby="homepage-blog-heading" className="py-10 small:py-14">
      <Container>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Heading id="homepage-blog-heading" level="h2">
              {labels.title}
            </Heading>
            <p className="mt-3 text-sm leading-7 text-muted-foreground small:text-base">
              {labels.description}
            </p>
          </div>
          <Link
            href="/blog"
            className="text-sm font-bold text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {labels.viewAll}
          </Link>
        </div>
        <div className="mt-7 grid gap-5 xsmall:grid-cols-2 lg:grid-cols-3">
          {articles.map((article) => (
            <ArticleCard
              key={article.id}
              article={article}
              labels={{ readMore: labels.readMore, minute: labels.minute }}
            />
          ))}
        </div>
      </Container>
    </section>
  )
}
