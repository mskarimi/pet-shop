import { Container } from "@components/ui"
import { blogJsonLd } from "@lib/blog/structured-data"
import { JsonLd } from "./components/json-ld"
import { BlogListingHeader } from "./components/listing"
import { BlogListingQueryContent } from "./components/listing-query-content"

export default function Blog({
  page,
  labels,
}: {
  page: number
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
      <BlogListingQueryContent page={page} labels={labels} />
    </Container>
  )
}
