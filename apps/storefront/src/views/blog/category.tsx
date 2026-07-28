import { Breadcrumb, Container } from "@components/ui"
import { categoryJsonLd } from "@lib/blog/structured-data"
import type { ArticleCategory } from "@lib/strapi/types"
import { JsonLd } from "./components/json-ld"
import { BlogListingHeader } from "./components/listing"
import { BlogCategoryQueryContent } from "./components/listing-query-content"

export function BlogCategory({
  category,
  page,
  labels,
}: {
  category: ArticleCategory
  page: number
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
      <BlogCategoryQueryContent
        slug={category.slug}
        page={page}
        labels={labels}
      />
    </Container>
  )
}
