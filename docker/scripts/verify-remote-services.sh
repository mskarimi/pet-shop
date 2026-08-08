#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"

compose run --rm --no-deps -T backend node - <<'NODE'
const { Client } = require("pg")
const { S3Client, HeadBucketCommand } = require("@aws-sdk/client-s3")

;(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000 })
  await db.connect(); await db.query("SELECT 1"); await db.end()
  const s3 = new S3Client({ endpoint: process.env.MINIO_ENDPOINT, region: process.env.MINIO_REGION, forcePathStyle: true, credentials: { accessKeyId: process.env.MINIO_ACCESS_KEY, secretAccessKey: process.env.MINIO_SECRET_KEY } })
  await s3.send(new HeadBucketCommand({ Bucket: process.env.MINIO_BUCKET }), { abortSignal: AbortSignal.timeout(10_000) })
  console.log("backend remote PostgreSQL and MinIO bucket reachable")
})().catch(() => { console.error("backend remote PostgreSQL or MinIO bucket is unavailable"); process.exit(1) })
NODE

compose run --rm --no-deps -T cms node - <<'NODE'
const { Client } = require("pg")
const { S3Client, HeadBucketCommand } = require("@aws-sdk/client-s3")

;(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false" } : false })
  await db.connect(); await db.query("SELECT 1"); await db.end()
  const s3 = new S3Client({ endpoint: process.env.MINIO_ENDPOINT, region: process.env.MINIO_REGION, forcePathStyle: true, credentials: { accessKeyId: process.env.MINIO_ACCESS_KEY, secretAccessKey: process.env.MINIO_SECRET_KEY } })
  await s3.send(new HeadBucketCommand({ Bucket: process.env.MINIO_STRAPI_BUCKET }), { abortSignal: AbortSignal.timeout(10_000) })
  console.log("cms remote PostgreSQL and MinIO bucket reachable")
})().catch(() => { console.error("cms remote PostgreSQL or MinIO bucket is unavailable"); process.exit(1) })
NODE
