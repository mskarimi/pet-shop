const checkEnvVariables = require("./check-env-variables")

checkEnvVariables()

/**
 * Medusa Cloud-related environment variables
 */
const S3_HOSTNAME = process.env.MEDUSA_CLOUD_S3_HOSTNAME
const S3_PATHNAME = process.env.MEDUSA_CLOUD_S3_PATHNAME
const STRAPI_API_URL = process.env.STRAPI_API_URL
const STRAPI_MEDIA_URL = process.env.STRAPI_MEDIA_URL
let strapiRemotePattern = null

if (STRAPI_API_URL) {
  try {
    const url = new URL(STRAPI_API_URL)
    strapiRemotePattern = {
      protocol: url.protocol.slice(0, -1),
      hostname: url.hostname,
      ...(url.port ? { port: url.port } : {}),
    }
  } catch {
    console.warn(
      "STRAPI_API_URL is not a valid URL; Strapi media will not be allowed by next/image.",
    )
  }
}

if (STRAPI_MEDIA_URL) {
  try {
    const url = new URL(STRAPI_MEDIA_URL)
    strapiRemotePattern = {
      protocol: url.protocol.slice(0, -1),
      hostname: url.hostname,
      ...(url.port ? { port: url.port } : {}),
    }
  } catch {
    console.warn(
      "STRAPI_MEDIA_URL is not a valid URL; Strapi media will not be allowed by next/image.",
    )
  }
}

/**
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  reactStrictMode: true,
  logging: {
    fetches: {
      fullUrl: true,
    },
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "http",
        hostname: "localhost",
      },
      {
        protocol: "https",
        hostname: "*.s3.*.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "*.s3.amazonaws.com",
      },
      ...(S3_HOSTNAME && S3_PATHNAME
        ? [
            {
              protocol: "https",
              hostname: S3_HOSTNAME,
              pathname: S3_PATHNAME,
            },
          ]
        : []),
      ...(strapiRemotePattern ? [strapiRemotePattern] : []),
    ],
  },
}

module.exports = nextConfig
