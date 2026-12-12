import assert from "node:assert/strict"
import { createRequire } from "node:module"
import test from "node:test"

import {
  COMMERCE_BROWSER_BASE_URL,
  CONTENT_BROWSER_BASE_URL,
  getCommerceBaseUrl,
  getContentBaseUrl,
  InternalServiceUrlConfigError,
} from "../src/lib/routing/urls.ts"
import { normalizePublicMediaUrl } from "../src/lib/media/public-url.ts"

const require = createRequire(import.meta.url)
const { createDevelopmentRewrites } = require("../routing-config.js")

test("browser service bases are stable same-origin namespaces", () => {
  assert.equal(COMMERCE_BROWSER_BASE_URL, "/api/commerce")
  assert.equal(CONTENT_BROWSER_BASE_URL, "/api/content")
  assert.equal(getCommerceBaseUrl(false, {}), "/api/commerce")
  assert.equal(getContentBaseUrl(false, {}), "/api/content")
})

test("server service bases require normalized internal origins", () => {
  assert.equal(
    getCommerceBaseUrl(true, {
      MEDUSA_INTERNAL_URL: "http://backend:9000/",
    }),
    "http://backend:9000",
  )
  assert.equal(
    getContentBaseUrl(true, {
      STRAPI_INTERNAL_URL: "http://cms:1337",
    }),
    "http://cms:1337",
  )
  assert.throws(
    () => getCommerceBaseUrl(true, {}),
    InternalServiceUrlConfigError,
  )
  assert.throws(
    () =>
      getContentBaseUrl(true, {
        STRAPI_INTERNAL_URL: "/api",
      }),
    /STRAPI_INTERNAL_URL must be an absolute/,
  )
  assert.throws(
    () =>
      getCommerceBaseUrl(true, {
        MEDUSA_INTERNAL_URL: "http://user:secret@backend:9000",
      }),
    /credential-free/,
  )
})

test("development rewrites use only fixed trusted targets", () => {
  const environment = {
    NODE_ENV: "development",
    MEDUSA_INTERNAL_URL: "http://backend:9000/",
    STRAPI_INTERNAL_URL: "http://cms:1337/",
    MINIO_PUBLIC_INTERNAL_URL: "http://minio:9000/",
    MINIO_MEDUSA_BUCKET: "pet-shop-medusa",
    MINIO_STRAPI_BUCKET: "pet-shop-strapi",
  }
  const rewrites = createDevelopmentRewrites(environment)

  assert.deepEqual(rewrites, [
    {
      source: "/api/commerce/store/:path*",
      destination: "http://backend:9000/store/:path*",
    },
    {
      source: "/api/commerce/payment/gateways/sep/callback",
      destination: "http://backend:9000/payment/gateways/sep/callback",
    },
    {
      source: "/api/commerce/payment/wallet/sep/callback",
      destination: "http://backend:9000/payment/wallet/sep/callback",
    },
    {
      source: "/api/content/articles/:path*",
      destination: "http://cms:1337/api/articles/:path*",
    },
    {
      source: "/api/content/categories/:path*",
      destination: "http://cms:1337/api/categories/:path*",
    },
    {
      source: "/media/commerce/:path*",
      destination: "http://minio:9000/pet-shop-medusa/:path*",
    },
    {
      source: "/media/content/:path*",
      destination: "http://minio:9000/pet-shop-strapi/:path*",
    },
  ])
  assert.deepEqual(
    createDevelopmentRewrites({ NODE_ENV: "production" }),
    [],
  )
  assert.deepEqual(createDevelopmentRewrites({ ...environment, NODE_ENV: "test" }), rewrites)
  assert.ok(rewrites.every(({ source }) => !source.includes(":host")))
  assert.throws(
    () =>
      createDevelopmentRewrites({
        NODE_ENV: "development",
        MEDUSA_INTERNAL_URL: "http://backend:9000",
        STRAPI_INTERNAL_URL: "http://cms:1337",
        MINIO_PUBLIC_INTERNAL_URL: "http://minio:9000/private/path",
        MINIO_MEDUSA_BUCKET: "pet-shop-medusa",
        MINIO_STRAPI_BUCKET: "pet-shop-strapi",
      }),
    /MINIO_PUBLIC_INTERNAL_URL must be a credential-free HTTP\(S\) origin/,
  )
  assert.throws(
    () =>
      createDevelopmentRewrites({
        NODE_ENV: "development",
        MEDUSA_INTERNAL_URL: "http://backend:9000",
        STRAPI_INTERNAL_URL: "http://cms:1337",
        MINIO_PUBLIC_INTERNAL_URL: "http://minio:9000",
        MINIO_MEDUSA_BUCKET: "../private",
        MINIO_STRAPI_BUCKET: "pet-shop-strapi",
      }),
    /MINIO_MEDUSA_BUCKET must be a fixed S3 bucket name/,
  )
  assert.throws(
    () =>
      createDevelopmentRewrites({
        NODE_ENV: "development",
        MEDUSA_INTERNAL_URL: "http://backend:9000",
        STRAPI_INTERNAL_URL: "http://cms:1337",
        MINIO_PUBLIC_INTERNAL_URL: "http://minio:9000",
        MINIO_MEDUSA_BUCKET: "192.168.1.1",
        MINIO_STRAPI_BUCKET: "pet-shop-strapi",
      }),
    /MINIO_MEDUSA_BUCKET must be a fixed S3 bucket name/,
  )
})

test("media normalization preserves queries and trusted responsibility", () => {
  const options = {
    bucket: "pet-shop-medusa",
    legacyOrigins: ["http://localhost:9100"],
  }
  assert.equal(
    normalizePublicMediaUrl(
      "http://localhost:9100/pet-shop-medusa/products/cat.webp?v=2",
      "commerce",
      options,
    ),
    "/media/commerce/products/cat.webp?v=2",
  )
  assert.equal(
    normalizePublicMediaUrl("/uploads/cover.webp?rev=3", "content"),
    "/media/content/cover.webp?rev=3",
  )
  assert.equal(
    normalizePublicMediaUrl("/media/content/cover.webp?rev=3", "content"),
    "/media/content/cover.webp?rev=3",
  )
  assert.equal(
    normalizePublicMediaUrl(
      "http://localhost:9100/media/medusa/products/cat.webp?rev=2#preview",
      "commerce",
      options,
    ),
    "/media/commerce/products/cat.webp?rev=2#preview",
  )
  assert.equal(
    normalizePublicMediaUrl(
      "http://localhost:9100/media/strapi/cover.webp?rev=3#cover",
      "content",
      options,
    ),
    "/media/content/cover.webp?rev=3#cover",
  )
  assert.equal(
    normalizePublicMediaUrl("/media/content/wrong.webp", "commerce"),
    null,
  )
  assert.equal(
    normalizePublicMediaUrl("/media/commerce/wrong.webp", "content"),
    null,
  )
  assert.equal(
    normalizePublicMediaUrl(
      "http://localhost:9100/media/strapi/wrong.webp",
      "commerce",
      options,
    ),
    null,
  )
  assert.equal(
    normalizePublicMediaUrl(
      "http://localhost:9100/media/medusa/wrong.webp",
      "content",
      options,
    ),
    null,
  )
  assert.equal(
    normalizePublicMediaUrl("products/cat.webp", "commerce"),
    "/media/commerce/products/cat.webp",
  )
  assert.equal(normalizePublicMediaUrl(null, "commerce"), null)
})

test("external and signed media URLs are immutable", () => {
  const external = "https://images.example.com/cat.webp?size=large"
  const protocolRelative = "//images.example.com/cat.webp?size=large"
  const signed =
    "http://localhost:9100/pet-shop-medusa/private.webp?X-Amz-Signature=abc"
  assert.equal(
    normalizePublicMediaUrl(external, "commerce", {
      legacyOrigins: ["http://localhost:9100"],
    }),
    external,
  )
  assert.equal(normalizePublicMediaUrl("javascript:alert(1)", "content"), null)
  assert.equal(
    normalizePublicMediaUrl(protocolRelative, "commerce", {
      legacyOrigins: ["http://localhost:9100"],
    }),
    protocolRelative,
  )
  assert.equal(
    normalizePublicMediaUrl(signed, "commerce", {
      legacyOrigins: ["http://localhost:9100"],
    }),
    signed,
  )
})
