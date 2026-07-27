import { Breadcrumb, Container, Heading } from "@components/ui"
import { categoryJsonLd } from "@lib/blog/structured-data"
import type { ArticleCategory, Paginated, Article } from "@lib/strapi/types"
import { ArticleCard } from "./components/article-card"
import { JsonLd } from "./components/json-ld"
import { BlogPagination } from "./components/pagination"

export function BlogCategory({
  category,
  articles,
  labels,
}: {
  category: ArticleCategory
  articles: Paginated<Article>
  labels: Record<
    | "blog"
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
    <Container className="py-8 small:py-12">
      <JsonLd data={categoryJsonLd(category, labels.blog)} />
      <Breadcrumb
        ariaLabel={labels.blog}
        items={[
          { label: labels.blog, href: "/blog" },
          { label: category.name, current: true },
        ]}
      />
      <header className="mt-7 max-w-2xl">
        <Heading level="h1">{category.name}</Heading>
        {category.description ? (
          <p className="mt-4 leading-8 text-muted-foreground">
            {category.description}
          </p>
        ) : null}
      </header>
      {articles.data.length ? (
        <section className="mt-10 grid gap-5 xsmall:grid-cols-2 small:grid-cols-3">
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
        pathname={`/blog/category/${category.slug}`}
        labels={labels}
      />
    </Container>
  )
}
