import "server-only"

import { cache } from "react"

import { getContentBaseUrl } from "@lib/routing/urls"

import { mapArticle, mapCategory, mapHomePage, mapPolicyPage } from "./mappers"
import type {
  Article,
  ArticleCategory,
  HomePage,
  Paginated,
  Pagination,
  PolicyPage,
} from "./types"

export const STRAPI_REVALIDATE_SECONDS = 3600
export const HOMEPAGE_ARTICLES_REVALIDATE_SECONDS = 600
const PAGE_SIZE = 12
const HOMEPAGE_CANDIDATE_COUNT = 8

const request = async <T>(
  path: string,
  tags: string[],
  revalidate = STRAPI_REVALIDATE_SECONDS,
): Promise<T> => {
  const token = process.env.STRAPI_API_TOKEN
  const response = await fetch(`${getContentBaseUrl()}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    signal: AbortSignal.timeout(10_000),
    next: { revalidate, tags },
  })
  if (!response.ok)
    throw new Error(`Strapi request failed (${response.status})`)
  return response.json() as Promise<T>
}

type RawList = { data?: unknown; meta?: { pagination?: Partial<Pagination> } }
const pagination = (value: RawList["meta"]): Pagination => {
  const result = value?.pagination
  if (
    !result ||
    ![result.page, result.pageSize, result.pageCount, result.total].every(
      (item) =>
        typeof item === "number" && Number.isSafeInteger(item) && item >= 0,
    )
  )
    throw new Error("Invalid Strapi pagination")
  return {
    page: result.page as number,
    pageSize: result.pageSize as number,
    pageCount: result.pageCount as number,
    total: result.total as number,
  }
}
const query = (entries: Record<string, string | number | undefined>) =>
  `?${new URLSearchParams(
    Object.entries(entries)
      .filter((entry): entry is [string, string] => entry[1] !== undefined)
      .map(([key, value]) => [key, String(value)]),
  ).toString()}`
const list = async <T>(
  path: string,
  mapper: (value: unknown) => T,
  tags: string[],
  revalidate?: number,
): Promise<Paginated<T>> => {
  const raw = await request<RawList>(path, tags, revalidate)
  if (!Array.isArray(raw.data)) throw new Error("Invalid Strapi response")
  return { data: raw.data.map(mapper), pagination: pagination(raw.meta) }
}

const single = async <T>(
  path: string,
  mapper: (value: unknown) => T,
  tags: string[],
): Promise<T | null> => {
  const raw = await request<{ data?: unknown }>(path, tags)
  return raw.data ? mapper(raw.data) : null
}

const articleFields = {
  "fields[0]": "title",
  "fields[1]": "slug",
  "fields[2]": "description",
  "fields[3]": "featured",
  "fields[4]": "publishedAt",
  "fields[5]": "updatedAt",
}
const cardPopulate = {
  ...articleFields,
  "populate[category][fields][0]": "name",
  "populate[category][fields][1]": "slug",
  "populate[cover][fields][0]": "url",
  "populate[cover][fields][1]": "alternativeText",
  "populate[cover][fields][2]": "width",
  "populate[cover][fields][3]": "height",
}
const seoPopulate = {
  "populate[seo][fields][0]": "metaTitle",
  "populate[seo][fields][1]": "metaDescription",
  "populate[seo][fields][2]": "canonicalUrl",
  "populate[seo][fields][3]": "noIndex",
  "populate[seo][populate][shareImage][fields][0]": "url",
}
const articlePopulate = {
  ...cardPopulate,
  ...seoPopulate,
  "populate[author][fields][0]": "name",
  "populate[author][populate][avatar][fields][0]": "url",
  "populate[author][populate][avatar][fields][1]": "alternativeText",
  "populate[blocks][on][shared.rich-text][fields][0]": "body",
  "populate[blocks][on][shared.quote][fields][0]": "title",
  "populate[blocks][on][shared.quote][fields][1]": "body",
  "populate[blocks][on][shared.media][populate][file][fields][0]": "url",
  "populate[blocks][on][shared.media][populate][file][fields][1]":
    "alternativeText",
  "populate[blocks][on][shared.media][populate][file][fields][2]": "mime",
  "populate[blocks][on][shared.media][populate][file][fields][3]": "width",
  "populate[blocks][on][shared.media][populate][file][fields][4]": "height",
  "populate[blocks][on][shared.slider][populate][files][fields][0]": "url",
  "populate[blocks][on][shared.slider][populate][files][fields][1]":
    "alternativeText",
  "populate[blocks][on][shared.slider][populate][files][fields][2]": "width",
  "populate[blocks][on][shared.slider][populate][files][fields][3]": "height",
}

export const listArticles = cache(
  async (page = 1): Promise<Paginated<Article>> =>
    list(
      `/api/articles${query({ status: "published", "pagination[page]": page, "pagination[pageSize]": PAGE_SIZE, "sort[0]": "publishedAt:desc", ...cardPopulate })}`,
      (value) => mapArticle(value),
      ["strapi:articles", `strapi:articles:${page}`],
    ),
)
export const listNewestHomepageArticles = cache(
  async (): Promise<Article[]> =>
    (
      await list(
        `/api/articles${query({ status: "published", "pagination[pageSize]": HOMEPAGE_CANDIDATE_COUNT, "sort[0]": "publishedAt:desc", "sort[1]": "createdAt:desc", ...cardPopulate })}`,
        mapArticle,
        [
          "strapi:articles",
          "strapi:homepage-articles",
          "strapi:homepage-newest",
        ],
        HOMEPAGE_ARTICLES_REVALIDATE_SECONDS,
      )
    ).data,
)
export const listMostViewedHomepageArticles = cache(
  async (): Promise<Article[]> =>
    (
      await list(
        `/api/articles${query({ status: "published", "pagination[pageSize]": HOMEPAGE_CANDIDATE_COUNT, "sort[0]": "viewCount:desc", "sort[1]": "publishedAt:desc", "sort[2]": "createdAt:desc", ...cardPopulate })}`,
        mapArticle,
        [
          "strapi:articles",
          "strapi:homepage-articles",
          "strapi:homepage-popular",
        ],
        HOMEPAGE_ARTICLES_REVALIDATE_SECONDS,
      )
    ).data,
)
export const listCategories = cache(
  async (): Promise<ArticleCategory[]> =>
    (
      await list(
        `/api/categories${query({ "sort[0]": "name:asc", "pagination[pageSize]": 100, "populate[image][fields][0]": "url", ...seoPopulate })}`,
        mapCategory,
        ["strapi:categories"],
      )
    ).data,
)
export const getCategory = cache(
  async (slug: string): Promise<ArticleCategory | null> =>
    (
      await list(
        `/api/categories${query({ "filters[slug][$eq]": slug, "pagination[pageSize]": 1, "populate[image][fields][0]": "url", ...seoPopulate })}`,
        mapCategory,
        ["strapi:categories", `strapi:category:${slug}`],
      )
    ).data[0] ?? null,
)
export const listCategoryArticles = cache(
  async (slug: string, page = 1): Promise<Paginated<Article>> =>
    list(
      `/api/articles${query({ status: "published", "filters[category][slug][$eq]": slug, "pagination[page]": page, "pagination[pageSize]": PAGE_SIZE, "sort[0]": "publishedAt:desc", ...cardPopulate })}`,
      mapArticle,
      [
        "strapi:articles",
        `strapi:category:${slug}`,
        `strapi:category:${slug}:${page}`,
      ],
    ),
)
export const getArticle = cache(
  async (slug: string): Promise<Article | null> =>
    (
      await list(
        `/api/articles${query({ status: "published", "filters[slug][$eq]": slug, "pagination[pageSize]": 1, ...articlePopulate })}`,
        (value) => mapArticle(value, true),
        ["strapi:articles", `strapi:article:${slug}`],
      )
    ).data[0] ?? null,
)
export const relatedArticles = cache(
  async (article: Article): Promise<Article[]> =>
    (
      await list(
        `/api/articles${query({ status: "published", "filters[category][slug][$eq]": article.category.slug, "filters[slug][$ne]": article.slug, "pagination[pageSize]": 3, "sort[0]": "publishedAt:desc", ...cardPopulate })}`,
        mapArticle,
        ["strapi:articles", `strapi:category:${article.category.slug}`],
      )
    ).data,
)
export const listSitemapArticles = cache(
  async (page = 1): Promise<Paginated<Article>> =>
    list(
      `/api/articles${query({ status: "published", "pagination[page]": page, "pagination[pageSize]": 100, "sort[0]": "updatedAt:desc", ...cardPopulate, ...seoPopulate })}`,
      mapArticle,
      ["strapi:articles", "strapi:sitemap", `strapi:sitemap:${page}`],
    ),
)

const homePagePopulate = {
  "fields[0]": "updatedAt",
  "populate[hero][fields][0]": "eyebrow",
  "populate[hero][fields][1]": "title",
  "populate[hero][fields][2]": "description",
  "populate[hero][fields][3]": "primaryCtaLabel",
  "populate[hero][fields][4]": "primaryCtaHref",
  "populate[hero][populate][image][fields][0]": "url",
  "populate[hero][populate][image][fields][1]": "alternativeText",
  "populate[hero][populate][image][fields][2]": "width",
  "populate[hero][populate][image][fields][3]": "height",
  "populate[faqSection][fields][0]": "title",
  "populate[faqSection][fields][1]": "description",
  "populate[faqs][status]": "published",
  "populate[faqs][fields][0]": "question",
  "populate[faqs][fields][1]": "answer",
  "populate[faqs][fields][2]": "sortOrder",
  "populate[faqs][fields][3]": "publishedAt",
  "populate[faqs][sort][0]": "sortOrder:asc",
  ...seoPopulate,
}

const policyPagePopulate = {
  "fields[0]": "eyebrow",
  "fields[1]": "title",
  "fields[2]": "description",
  "fields[3]": "introductionTitle",
  "fields[4]": "introduction",
  "fields[5]": "stepsTitle",
  "fields[6]": "steps",
  "fields[7]": "updatedAt",
  "populate[sections][fields][0]": "title",
  "populate[sections][fields][1]": "description",
  "populate[sections][fields][2]": "items",
  "populate[notes][fields][0]": "title",
  "populate[notes][fields][1]": "description",
  "populate[related][fields][0]": "href",
  "populate[related][fields][1]": "label",
  "populate[related][fields][2]": "description",
  ...seoPopulate,
}

export const getPublishedHomePage = cache(
  async (): Promise<HomePage | null> =>
    single(
      `/api/home-page${query({ status: "published", ...homePagePopulate })}`,
      mapHomePage,
      ["strapi:home", "strapi:faq"],
    ),
)

const getPublishedPolicyPage = (path: string, tag: string) =>
  cache(
    async (): Promise<PolicyPage | null> =>
      single(
        `${path}${query({ status: "published", ...policyPagePopulate })}`,
        mapPolicyPage,
        [tag],
      ),
  )

export const getPublishedShippingPage = getPublishedPolicyPage(
  "/api/shipping-page",
  "strapi:shipping",
)
export const getPublishedReturnPage = getPublishedPolicyPage(
  "/api/return-page",
  "strapi:return",
)
