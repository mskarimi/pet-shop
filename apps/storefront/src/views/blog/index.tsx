import Link from "next/link"

import { Container, Heading } from "@components/ui"
import { blogJsonLd } from "@lib/blog/structured-data"
import type { ArticleCategory, Paginated, Article } from "@lib/strapi/types"
import { ArticleCard } from "./components/article-card"
import { JsonLd } from "./components/json-ld"
import { BlogPagination } from "./components/pagination"

export default function Blog({
  articles,
  categories,
  labels,
}: {
  articles: Paginated<Article>
  categories: ArticleCategory[]
  labels: Record<
    | "title"
    | "description"
    | "empty"
    | "readMore"
    | "minute"
    | "previous"
    | "next"
    | "page"
    | "of",
    string
  >
}) {
  return (
    <Container className="py-10 small:py-16">
      <JsonLd data={blogJsonLd(labels.title)} />
      <header className="max-w-2xl">
        <Heading level="h1">{labels.title}</Heading>
        <p className="mt-4 leading-8 text-muted-foreground">
          {labels.description}
        </p>
      </header>
      {categories.length ? (
        <nav aria-label={labels.title} className="mt-8 flex flex-wrap gap-2">
          {categories.map((category) => (
            <Link
              key={category.id}
              href={`/blog/category/${category.slug}`}
              className="rounded-full border border-border bg-card px-4 py-2 text-sm font-bold text-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {category.name}
            </Link>
          ))}
        </nav>
      ) : null}
      {articles.data.length ? (
        <section
          aria-label={labels.title}
          className="mt-10 grid gap-5 xsmall:grid-cols-2 small:grid-cols-3"
        >
          {articles.data.map((article) => (
            <ArticleCard key={article.id} article={article} labels={labels} />
          ))}
        </section>
      ) : (
        <p className="mt-10 rounded-large border border-border bg-muted p-6 text-muted-foreground">
          {labels.empty}
        </p>
      )}
      <BlogPagination
        pagination={articles.pagination}
        pathname="/blog"
        labels={labels}
      />
    </Container>
  )
}
