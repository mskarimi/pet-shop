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

export type HomeHero = {
  eyebrow?: string | null
  title: string
  description?: string | null
  primaryCtaLabel?: string | null
  primaryCtaHref?: string | null
  image?: StrapiMedia | null
}

export type Faq = {
  id: string
  question: string
  answer: string
  sortOrder: number
  publishedAt?: string | null
}

export type HomePage = {
  hero?: HomeHero | null
  faqSection?: { title?: string | null; description?: string | null } | null
  faqs: Faq[]
  seo?: Seo | null
  updatedAt?: string | null
}

export type PolicyContentSection = {
  title: string
  description?: string | null
  items: string[]
}

export type PolicyPage = {
  eyebrow?: string | null
  title: string
  description?: string | null
  introductionTitle?: string | null
  introduction?: string | null
  sections: PolicyContentSection[]
  stepsTitle?: string | null
  steps: string[]
  notes: Array<{ title: string; description: string }>
  related?: { href: string; label: string; description?: string | null } | null
  seo?: Seo | null
  updatedAt?: string | null
}
