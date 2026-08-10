export type MediaResponsibility = "commerce" | "content"

export type PublicMediaOptions = {
  bucket?: string
  legacyOrigins?: readonly (string | undefined)[]
}

const SIGNATURE_PARAMETERS = new Set(["signature", "awsaccesskeyid"])

const isSignedUrl = (url: URL) =>
  Array.from(url.searchParams.keys()).some((key) => {
    const normalized = key.toLowerCase()
    return (
      normalized.startsWith("x-amz-") ||
      SIGNATURE_PARAMETERS.has(normalized)
    )
  })

const configuredOrigins = (
  values: PublicMediaOptions["legacyOrigins"],
): Set<string> =>
  new Set(
    (values ?? []).flatMap((value) => {
      if (!value) return []
      try {
        return [new URL(value).origin]
      } catch {
        return []
      }
    }),
  )

const stripKnownPrefix = (
  pathname: string,
  responsibility: MediaResponsibility,
  bucket?: string,
) => {
  const segments = pathname.replace(/^\/+/, "").split("/")
  const compatibilityPrefix =
    responsibility === "commerce" ? "medusa" : "strapi"

  if (
    segments[0] === "media" &&
    (segments[1] === responsibility ||
      segments[1] === compatibilityPrefix)
  ) {
    return segments.slice(2).join("/")
  }

  if (
    segments[0] === "media" &&
    ["commerce", "content", "medusa", "strapi"].includes(segments[1])
  ) {
    return ""
  }

  if (responsibility === "content" && segments[0] === "uploads") {
    return segments.slice(1).join("/")
  }

  if (bucket && segments[0] === bucket) {
    return segments.slice(1).join("/")
  }

  return segments.join("/")
}

export const normalizePublicMediaUrl = (
  input: string | null | undefined,
  responsibility: MediaResponsibility,
  options: PublicMediaOptions = {},
): string | null => {
  if (!input) return null
  if (input.startsWith(`/media/${responsibility}/`)) return input
  const compatibilityPrefix =
    responsibility === "commerce" ? "medusa" : "strapi"
  if (
    input.startsWith("/media/") &&
    !input.startsWith(`/media/${compatibilityPrefix}/`)
  ) {
    return null
  }
  if (input.startsWith("//")) return input

  let absolute: URL | null = null
  try {
    absolute = new URL(input)
  } catch {
    absolute = null
  }

  if (absolute) {
    if (!["http:", "https:"].includes(absolute.protocol)) return null
    if (isSignedUrl(absolute)) return input
    if (!configuredOrigins(options.legacyOrigins).has(absolute.origin)) {
      return input
    }
  }

  const relative = absolute
    ? `${absolute.pathname}${absolute.search}${absolute.hash}`
    : input
  const parsed = new URL(relative, "http://media.local")
  if (isSignedUrl(parsed)) return input

  const key = stripKnownPrefix(
    parsed.pathname,
    responsibility,
    options.bucket,
  )
  if (!key) return null

  return `/media/${responsibility}/${key}${parsed.search}${parsed.hash}`
}

const csv = (value: string | undefined) =>
  value
    ?.split(",")
    .map((entry) => entry.trim())
    .filter(Boolean) ?? []

export const normalizeCommerceMediaUrl = (
  input: string | null | undefined,
) =>
  normalizePublicMediaUrl(input, "commerce", {
    bucket: process.env.NEXT_PUBLIC_LEGACY_COMMERCE_MEDIA_BUCKET,
    legacyOrigins: [
      process.env.NEXT_PUBLIC_BASE_URL,
      ...csv(process.env.NEXT_PUBLIC_LEGACY_COMMERCE_MEDIA_ORIGINS),
    ],
  })
