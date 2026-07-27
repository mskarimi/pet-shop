import { Container } from "@components/ui"
import { blogJsonLd } from "@lib/blog/structured-data"
import type { ArticleCategory, Paginated, Article } from "@lib/strapi/types"
import { JsonLd } from "./components/json-ld"
import {
  BlogArticleGrid,
  BlogCategoryNavigation,
  BlogEmptyState,
  BlogListingHeader,
} from "./components/listing"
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
    | "listingTitle"
    | "listingDescription"
    | "allArticles"
    | "articles"
    | "emptyTitle"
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
      <BlogListingHeader
        title={labels.listingTitle}
        description={labels.listingDescription}
      />
      <BlogCategoryNavigation
        categories={categories}
        labels={{ title: labels.title, allArticles: labels.allArticles }}
      />
      {articles.data.length ? (
        <section aria-labelledby="blog-articles-heading" className="mt-10 small:mt-12">
          <h2 id="blog-articles-heading" className="text-xl font-black text-foreground small:text-2xl">
            {labels.articles}
          </h2>
          <BlogArticleGrid articles={articles.data} labels={labels} />
        </section>
      ) : (
        <BlogEmptyState
          title={labels.emptyTitle}
          description={labels.empty}
        />
      )}
      <BlogPagination
        pagination={articles.pagination}
        pathname="/blog"
        labels={labels}
      />
    </Container>
  )
}
