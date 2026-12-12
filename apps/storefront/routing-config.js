class RoutingConfigurationError extends Error {
  constructor(variableName, reason) {
    super(`${variableName} ${reason}`)
    this.name = "RoutingConfigurationError"
  }
}

const normalizeOrigin = (value, variableName) => {
  if (!value) {
    throw new RoutingConfigurationError(variableName, "is not configured")
  }

  let url
  try {
    url = new URL(value)
  } catch {
    throw new RoutingConfigurationError(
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
    throw new RoutingConfigurationError(
      variableName,
      "must be a credential-free HTTP(S) origin",
    )
  }

  return url.origin
}

const requireBucket = (value, variableName) => {
  if (
    !value ||
    value.length < 3 ||
    value.length > 63 ||
    !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(value) ||
    value.includes("..") ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)
  ) {
    throw new RoutingConfigurationError(
      variableName,
      "must be a fixed S3 bucket name",
    )
  }
  return value
}

const createDevelopmentRewrites = (environment = process.env) => {
  if (!["development", "test"].includes(environment.NODE_ENV)) return []

  const medusa = normalizeOrigin(
    environment.MEDUSA_INTERNAL_URL,
    "MEDUSA_INTERNAL_URL",
  )
  const strapi = normalizeOrigin(
    environment.STRAPI_INTERNAL_URL,
    "STRAPI_INTERNAL_URL",
  )
  const minio = normalizeOrigin(
    environment.MINIO_PUBLIC_INTERNAL_URL,
    "MINIO_PUBLIC_INTERNAL_URL",
  )
  const commerceBucket = requireBucket(
    environment.MINIO_MEDUSA_BUCKET,
    "MINIO_MEDUSA_BUCKET",
  )
  const contentBucket = requireBucket(
    environment.MINIO_STRAPI_BUCKET,
    "MINIO_STRAPI_BUCKET",
  )

  return [
    {
      source: "/api/commerce/store/:path*",
      destination: `${medusa}/store/:path*`,
    },
    {
      source: "/api/commerce/payment/gateways/sep/callback",
      destination: `${medusa}/payment/gateways/sep/callback`,
    },
    {
      source: "/api/commerce/payment/wallet/sep/callback",
      destination: `${medusa}/payment/wallet/sep/callback`,
    },
    {
      source: "/api/content/articles/:path*",
      destination: `${strapi}/api/articles/:path*`,
    },
    {
      source: "/api/content/categories/:path*",
      destination: `${strapi}/api/categories/:path*`,
    },
    {
      source: "/media/commerce/:path*",
      destination: `${minio}/${commerceBucket}/:path*`,
    },
    {
      source: "/media/content/:path*",
      destination: `${minio}/${contentBucket}/:path*`,
    },
  ]
}

module.exports = {
  RoutingConfigurationError,
  createDevelopmentRewrites,
  normalizeOrigin,
}
