import "server-only"

import type { StrapiMedia } from "./types"

const baseUrl = () =>
  (process.env.STRAPI_MEDIA_URL || process.env.STRAPI_API_URL)?.replace(
    /\/$/,
    "",
  )

export const normalizeStrapiMediaUrl = (url?: string | null) => {
  if (!url) return null
  if (/^https?:\/\//i.test(url)) return url
  const base = baseUrl()
  return base ? `${base}${url.startsWith("/") ? "" : "/"}${url}` : null
}

export const isTrustedStrapiMediaUrl = (url: string) => {
  const normalized = normalizeStrapiMediaUrl(url)
  if (!normalized) return null
  const trustedOrigins = [
    process.env.STRAPI_API_URL,
    process.env.STRAPI_MEDIA_URL,
  ]
    .filter((value): value is string => Boolean(value))
    .map((value) => new URL(value).origin)
  return trustedOrigins.includes(new URL(normalized).origin) ? normalized : null
}

export const toMedia = (value: unknown): StrapiMedia | null => {
  const source = unwrap(value)
  if (!isRecord(source) || typeof source.url !== "string") return null
  const url = normalizeStrapiMediaUrl(source.url)
  return url
    ? {
        url,
        alternativeText: text(source.alternativeText),
        mime: text(source.mime),
        width: numberOrNull(source.width),
        height: numberOrNull(source.height),
      }
    : null
}

export const unwrap = (value: unknown): unknown =>
  isRecord(value) && "data" in value ? value.data : value

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export const text = (value: unknown): string | null =>
  typeof value === "string" ? value : null

const numberOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null
