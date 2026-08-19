import "server-only"

import { isRecord, text, toMedia, unwrap } from "./media"
import type {
  Article,
  ArticleBlock,
  ArticleCategory,
  ArticleAuthor,
  Faq,
  HomePage,
  PolicyContentSection,
  PolicyPage,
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

const integer = (value: unknown, fallback = 0) =>
  typeof value === "number" && Number.isSafeInteger(value) ? value : fallback

const mapFaq = (value: unknown): Faq | null => {
  const source = entity(value)
  if (!source || !text(source.publishedAt)) return null
  const question = text(source.question)
  const answer = text(source.answer)
  if (!question || !answer) return null
  return {
    id: id(value),
    question,
    answer,
    sortOrder: integer(source.sortOrder),
    publishedAt: text(source.publishedAt),
  }
}

export const mapHomePage = (value: unknown): HomePage => {
  const source = entity(value)
  if (!source) throw new Error("Invalid Strapi home page")
  const heroSource = entity(source.hero)
  const heroTitle = heroSource && text(heroSource.title)
  const primaryCtaHref = heroSource && text(heroSource.primaryCtaHref)
  const faqs = array(source.faqs)
    .map(mapFaq)
    .filter((faq): faq is Faq => Boolean(faq))
    .sort((first, second) => first.sortOrder - second.sortOrder)
  return {
    hero: heroTitle
      ? {
          eyebrow: text(heroSource?.eyebrow),
          title: heroTitle,
          description: text(heroSource?.description),
          primaryCtaLabel: text(heroSource?.primaryCtaLabel),
          primaryCtaHref:
            primaryCtaHref?.startsWith("/") && !primaryCtaHref.startsWith("//")
              ? primaryCtaHref
              : null,
          image: toMedia(heroSource?.image),
        }
      : null,
    faqSection: entity(source.faqSection)
      ? {
          title: text(entity(source.faqSection)?.title),
          description: text(entity(source.faqSection)?.description),
        }
      : null,
    faqs,
    seo: mapSeo(source.seo),
    updatedAt: text(source.updatedAt),
  }
}

const strings = (value: unknown) =>
  array(value).filter((item): item is string => typeof item === "string")

const mapPolicySection = (value: unknown): PolicyContentSection | null => {
  const source = entity(value)
  const title = source && text(source.title)
  if (!source || !title) return null
  return {
    title,
    description: text(source.description),
    items: strings(source.items),
  }
}

const mapNote = (value: unknown) => {
  const source = entity(value)
  const title = source && text(source.title)
  const description = source && text(source.description)
  return title && description ? { title, description } : null
}

export const mapPolicyPage = (value: unknown): PolicyPage => {
  const source = entity(value)
  const title = source && text(source.title)
  if (!source || !title) throw new Error("Invalid Strapi policy page")
  const relatedSource = entity(source.related)
  const relatedHref = relatedSource && text(relatedSource.href)
  const relatedLabel = relatedSource && text(relatedSource.label)
  return {
    eyebrow: text(source.eyebrow),
    title,
    description: text(source.description),
    introductionTitle: text(source.introductionTitle),
    introduction: text(source.introduction),
    sections: array(source.sections)
      .map(mapPolicySection)
      .filter((section): section is PolicyContentSection => Boolean(section)),
    stepsTitle: text(source.stepsTitle),
    steps: strings(source.steps),
    notes: array(source.notes)
      .map(mapNote)
      .filter((note): note is { title: string; description: string } =>
        Boolean(note),
      ),
    related:
      relatedHref && relatedLabel
        ? {
            href:
              relatedHref.startsWith("/") && !relatedHref.startsWith("//")
                ? relatedHref
                : "/",
            label: relatedLabel,
            description: text(relatedSource?.description),
          }
        : null,
    seo: mapSeo(source.seo),
    updatedAt: text(source.updatedAt),
  }
}

export const array = (value: unknown): unknown[] => {
  const unwrapped = unwrap(value)
  return Array.isArray(unwrapped) ? unwrapped : []
}
