export type StrapiMedia = {
  url: string
  alternativeText?: string | null
  mime?: string | null
  width?: number | null
  height?: number | null
}

export type ArticleCategory = {
  id: string
  name: string
  slug: string
  description?: string | null
  image?: StrapiMedia | null
  seo?: Seo | null
  updatedAt?: string | null
}

export type ArticleAuthor = { name: string; avatar?: StrapiMedia | null }

export type Seo = {
  metaTitle?: string | null
  metaDescription?: string | null
  canonicalUrl?: string | null
  noIndex?: boolean | null
  shareImage?: StrapiMedia | null
}

export type ArticleBlock =
  | { type: "rich-text"; body: string }
  | { type: "quote"; title?: string | null; body?: string | null }
  | { type: "media"; file?: StrapiMedia | null }
  | { type: "slider"; files: StrapiMedia[] }

export type Article = {
  id: string
  title: string
  slug: string
  description: string
  cover?: StrapiMedia | null
  category: ArticleCategory
  author?: ArticleAuthor | null
  blocks?: ArticleBlock[]
  seo?: Seo | null
  featured: boolean
  publishedAt?: string | null
  updatedAt?: string | null
}

export type Pagination = {
  page: number
  pageSize: number
  pageCount: number
  total: number
}
export type Paginated<T> = { data: T[]; pagination: Pagination }
