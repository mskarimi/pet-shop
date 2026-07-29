import "server-only"

import { normalizePublicMediaUrl } from "@lib/media/public-url"

import type { StrapiMedia } from "./types"

const legacyMediaOrigins = () =>
  process.env.STRAPI_LEGACY_MEDIA_ORIGINS?.split(",")
    .map((value) => value.trim())
    .filter(Boolean) ?? []

const configuredMediaOrigins = () =>
  [process.env.STRAPI_MEDIA_URL, ...legacyMediaOrigins()].flatMap((value) => {
    if (!value) return []
    try {
      return [new URL(value).origin]
    } catch {
      return []
    }
  })

export const normalizeStrapiMediaUrl = (url?: string | null) => {
  return normalizePublicMediaUrl(url, "content", {
    bucket: process.env.MINIO_STRAPI_BUCKET,
    legacyOrigins: [
      process.env.NEXT_PUBLIC_BASE_URL,
      process.env.STRAPI_MEDIA_URL,
      process.env.STRAPI_INTERNAL_URL,
      ...legacyMediaOrigins(),
    ],
  })
}

export const isTrustedStrapiMediaUrl = (url: string) => {
  const normalized = normalizeStrapiMediaUrl(url)
  if (!normalized) return null
  if (normalized.startsWith("/media/content/")) return normalized

  try {
    return configuredMediaOrigins().includes(new URL(normalized).origin)
      ? normalized
      : null
  } catch {
    return null
  }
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
