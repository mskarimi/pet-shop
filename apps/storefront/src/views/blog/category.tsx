import { Breadcrumb, Container } from "@components/ui"
import { categoryJsonLd } from "@lib/blog/structured-data"
import type { ArticleCategory, Paginated, Article } from "@lib/strapi/types"
import { JsonLd } from "./components/json-ld"
import {
  BlogArticleGrid,
  BlogEmptyState,
  BlogListingHeader,
} from "./components/listing"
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
    | "articles"
    | "emptyTitle"
    | "emptyAction"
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
      <div className="mt-5">
        <BlogListingHeader
          title={category.name}
          description={category.description}
        />
      </div>
      {articles.data.length ? (
        <section aria-labelledby="category-articles-heading" className="mt-10 small:mt-12">
          <h2 id="category-articles-heading" className="text-xl font-black text-foreground small:text-2xl">
            {labels.articles}
          </h2>
          <BlogArticleGrid articles={articles.data} labels={labels} />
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
        pagination={articles.pagination}
        pathname={`/blog/category/${category.slug}`}
        labels={labels}
      />
    </Container>
  )
}
