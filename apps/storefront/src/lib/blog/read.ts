import type {
  Article,
  ArticleBlock,
  ArticleCategory,
  ArticleAuthor,
  Paginated,
  Pagination,
  Seo,
  StrapiMedia,
} from "@lib/strapi/types"

export type BlogListingData = {
  articles: Paginated<Article>
  categories: ArticleCategory[]
}

export type BlogCategoryData = {
  category: ArticleCategory
  articles: Paginated<Article>
}

export type BlogArticleData = { article: Article; related: Article[] }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isNullableString = (value: unknown) =>
  value === undefined || value === null || typeof value === "string"

const isMedia = (value: unknown): value is StrapiMedia | null | undefined =>
  value === undefined ||
  value === null ||
  (isRecord(value) &&
    typeof value.url === "string" &&
    isNullableString(value.alternativeText) &&
    isNullableString(value.mime) &&
    (value.width === undefined || value.width === null || typeof value.width === "number") &&
    (value.height === undefined || value.height === null || typeof value.height === "number"))

const isSeo = (value: unknown): value is Seo | null | undefined =>
  value === undefined ||
  value === null ||
  (isRecord(value) &&
    isNullableString(value.metaTitle) &&
    isNullableString(value.metaDescription) &&
    isNullableString(value.canonicalUrl) &&
    (value.noIndex === undefined || value.noIndex === null || typeof value.noIndex === "boolean") &&
    isMedia(value.shareImage))

const isCategory = (value: unknown): value is ArticleCategory =>
  isRecord(value) &&
  typeof value.id === "string" &&
  typeof value.name === "string" &&
  typeof value.slug === "string" &&
  isNullableString(value.description) &&
  isMedia(value.image) &&
  isSeo(value.seo) &&
  isNullableString(value.updatedAt)

const isAuthor = (value: unknown): value is ArticleAuthor | null | undefined =>
  value === undefined ||
  value === null ||
  (isRecord(value) && typeof value.name === "string" && isMedia(value.avatar))

const isBlock = (value: unknown): value is ArticleBlock => {
  if (!isRecord(value) || typeof value.type !== "string") return false
  switch (value.type) {
    case "rich-text":
      return typeof value.body === "string"
    case "quote":
      return isNullableString(value.title) && isNullableString(value.body)
    case "media":
      return isMedia(value.file)
    case "slider":
      return (
        Array.isArray(value.files) &&
        value.files.every(
          (file): file is StrapiMedia =>
            isRecord(file) &&
            typeof file.url === "string" &&
            isNullableString(file.alternativeText) &&
            isNullableString(file.mime) &&
            (file.width === undefined ||
              file.width === null ||
              typeof file.width === "number") &&
            (file.height === undefined ||
              file.height === null ||
              typeof file.height === "number"),
        )
      )
    default:
      return false
  }
}

const isArticle = (value: unknown): value is Article =>
  isRecord(value) &&
  typeof value.id === "string" &&
  typeof value.title === "string" &&
  typeof value.slug === "string" &&
  typeof value.description === "string" &&
  isMedia(value.cover) &&
  isCategory(value.category) &&
  isAuthor(value.author) &&
  (value.blocks === undefined ||
    (Array.isArray(value.blocks) && value.blocks.every(isBlock))) &&
  isSeo(value.seo) &&
  typeof value.featured === "boolean" &&
  isNullableString(value.publishedAt) &&
  isNullableString(value.updatedAt)

const isPagination = (value: unknown): value is Pagination =>
  isRecord(value) &&
  [value.page, value.pageSize, value.pageCount, value.total].every(
    (item) => typeof item === "number" && Number.isSafeInteger(item) && item >= 0,
  )

const isPaginatedArticles = (value: unknown): value is Paginated<Article> =>
  isRecord(value) &&
  Array.isArray(value.data) &&
  value.data.every(isArticle) &&
  isPagination(value.pagination)

const parseResponse = async <T>(
  responsePromise: Promise<Response>,
  guard: (value: unknown) => value is T,
): Promise<T> => {
  const response = await responsePromise
  if (!response.ok) throw new Error("Unable to load blog content")
  const payload: unknown = await response.json()
  if (!guard(payload)) throw new Error("Invalid blog response")
  return payload
}

const pageQuery = (page: number) => `?page=${encodeURIComponent(String(page))}`

export const blogReadService = {
  list: (page: number) =>
    parseResponse(fetch(`/api/blog/listing${pageQuery(page)}`), isBlogListingData),
  category: (slug: string, page: number) =>
    parseResponse(
      fetch(
        `/api/blog/categories/${encodeURIComponent(slug)}${pageQuery(page)}`,
      ),
      isBlogCategoryData,
    ),
  article: (slug: string) =>
    parseResponse(
      fetch(`/api/blog/articles/${encodeURIComponent(slug)}`),
      isBlogArticleData,
    ),
}

const isBlogListingData = (value: unknown): value is BlogListingData =>
  isRecord(value) &&
  isPaginatedArticles(value.articles) &&
  Array.isArray(value.categories) &&
  value.categories.every(isCategory)

const isBlogCategoryData = (value: unknown): value is BlogCategoryData =>
  isRecord(value) && isCategory(value.category) && isPaginatedArticles(value.articles)

const isBlogArticleData = (value: unknown): value is BlogArticleData =>
  isRecord(value) &&
  isArticle(value.article) &&
  Array.isArray(value.related) &&
  value.related.every(isArticle)
