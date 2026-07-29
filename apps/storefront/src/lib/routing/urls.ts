export const COMMERCE_BROWSER_BASE_URL = "/api/commerce"
export const CONTENT_BROWSER_BASE_URL = "/api/content"

export type ServiceEnvironment = Readonly<
  Record<string, string | undefined>
>

export class InternalServiceUrlConfigError extends Error {
  constructor(variableName: string, reason: string) {
    super(`${variableName} ${reason}`)
    this.name = "InternalServiceUrlConfigError"
  }
}

export const normalizeInternalServiceUrl = (
  value: string | undefined,
  variableName: string,
) => {
  if (!value) {
    throw new InternalServiceUrlConfigError(variableName, "is not configured")
  }

  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new InternalServiceUrlConfigError(
      variableName,
      "must be an absolute HTTP(S) URL",
    )
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== "/" && url.pathname !== "")
  ) {
    throw new InternalServiceUrlConfigError(
      variableName,
      "must be a credential-free HTTP(S) origin",
    )
  }

  return url.origin
}

export const getCommerceBaseUrl = (
  server = typeof window === "undefined",
  environment: ServiceEnvironment = process.env,
) =>
  server
    ? normalizeInternalServiceUrl(
        environment.MEDUSA_INTERNAL_URL,
        "MEDUSA_INTERNAL_URL",
      )
    : COMMERCE_BROWSER_BASE_URL

export const getContentBaseUrl = (
  server = typeof window === "undefined",
  environment: ServiceEnvironment = process.env,
) =>
  server
    ? normalizeInternalServiceUrl(
        environment.STRAPI_INTERNAL_URL,
        "STRAPI_INTERNAL_URL",
      )
    : CONTENT_BROWSER_BASE_URL
