import "server-only"

import { isRecord, text, toMedia, unwrap } from "./media"
import type {
  Article,
  ArticleBlock,
  ArticleCategory,
  ArticleAuthor,
  Seo,
} from "./types"

const entity = (value: unknown): Record<string, unknown> | null => {
  const unwrapped = unwrap(value)
  if (!isRecord(unwrapped)) return null
  return isRecord(unwrapped.attributes) ? unwrapped.attributes : unwrapped
}

const required = (value: unknown, label: string) => {
  const result = text(value)
  if (!result) throw new Error(`Invalid Strapi ${label}`)
  return result
}

const id = (value: unknown) => {
  const record = entity(value)
  const valueId = record?.documentId ?? record?.id
  if (typeof valueId !== "string" && typeof valueId !== "number")
    throw new Error("Invalid Strapi id")
  return String(valueId)
}

export const mapSeo = (value: unknown): Seo | null => {
  const source = entity(value)
  if (!source) return null
  return {
    metaTitle: text(source.metaTitle),
    metaDescription: text(source.metaDescription),
    canonicalUrl: text(source.canonicalUrl),
    noIndex: typeof source.noIndex === "boolean" ? source.noIndex : null,
    shareImage: toMedia(source.shareImage),
  }
}

export const mapCategory = (value: unknown): ArticleCategory => {
  const source = entity(value)
  if (!source) throw new Error("Invalid Strapi category")
  return {
    id: id(value),
    name: required(source.name, "category name"),
    slug: required(source.slug, "category slug"),
    description: text(source.description),
    image: toMedia(source.image),
    seo: mapSeo(source.seo),
    updatedAt: text(source.updatedAt),
  }
}

const mapAuthor = (value: unknown): ArticleAuthor | null => {
  const source = entity(value)
  const name = source && text(source.name)
  return name ? { name, avatar: toMedia(source.avatar) } : null
}

const mapBlock = (value: unknown): ArticleBlock | null => {
  if (!isRecord(value) || typeof value.__component !== "string") return null
  switch (value.__component) {
    case "shared.rich-text":
      return typeof value.body === "string"
        ? { type: "rich-text", body: value.body }
        : null
    case "shared.quote":
      return { type: "quote", title: text(value.title), body: text(value.body) }
    case "shared.media":
      return { type: "media", file: toMedia(value.file) }
    case "shared.slider":
      return {
        type: "slider",
        files: array(value.files)
          .map(toMedia)
          .filter((file): file is NonNullable<typeof file> => Boolean(file)),
      }
    default:
      return null
  }
}

export const mapArticle = (value: unknown, includeBlocks = false): Article => {
  const source = entity(value)
  if (!source) throw new Error("Invalid Strapi article")
  const category = unwrap(source.category)
  if (!category) throw new Error("Article category is missing")
  const blocks = includeBlocks
    ? array(source.blocks)
        .map(mapBlock)
        .filter((block): block is ArticleBlock => Boolean(block))
    : undefined
  return {
    id: id(value),
    title: required(source.title, "article title"),
    slug: required(source.slug, "article slug"),
    description: required(source.description, "article description"),
    cover: toMedia(source.cover),
    category: mapCategory(category),
    author: mapAuthor(source.author),
    blocks,
    seo: mapSeo(source.seo),
    featured: source.featured === true,
    publishedAt: text(source.publishedAt),
    updatedAt: text(source.updatedAt),
  }
}

export const array = (value: unknown): unknown[] => {
  const unwrapped = unwrap(value)
  return Array.isArray(unwrapped) ? unwrapped : []
}
