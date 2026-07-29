#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"

compose run --rm --no-deps -T backend node - <<'NODE'
const { Client } = require("pg")
const { S3Client, HeadBucketCommand } = require("@aws-sdk/client-s3")
const net = require("node:net")
const tls = require("node:tls")

const redisCommand = (parts) => `*${parts.length}\r\n${parts.map((part) => `$${Buffer.byteLength(part)}\r\n${part}\r\n`).join("")}`
const redisCheck = () => new Promise((resolve, reject) => {
  const url = new URL(process.env.REDIS_URL)
  const commands = []
  if (url.username || url.password) commands.push(["AUTH", decodeURIComponent(url.username || "default"), decodeURIComponent(url.password)])
  if (url.pathname.length > 1) commands.push(["SELECT", url.pathname.slice(1)])
  commands.push(["PING"])
  const socket = (url.protocol === "rediss:" ? tls : net).connect({ host: url.hostname, port: Number(url.port || 6379), rejectUnauthorized: process.env.REDIS_TLS_REJECT_UNAUTHORIZED !== "false" })
  let index = 0
  socket.setTimeout(10_000, () => socket.destroy(new Error("timeout")))
  socket.once("error", reject)
  socket.once(url.protocol === "rediss:" ? "secureConnect" : "connect", () => socket.write(redisCommand(commands[index++])))
  socket.on("data", (data) => {
    if (data[0] === 45) return socket.destroy(new Error("Redis rejected authentication, database selection, or PING"))
    if (index === commands.length) { socket.end(); resolve() } else socket.write(redisCommand(commands[index++]))
  })
})

;(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000 })
  await db.connect(); await db.query("SELECT 1"); await db.end()
  await redisCheck()
  const s3 = new S3Client({ endpoint: process.env.MINIO_ENDPOINT, region: process.env.MINIO_REGION, forcePathStyle: true, credentials: { accessKeyId: process.env.MINIO_ACCESS_KEY, secretAccessKey: process.env.MINIO_SECRET_KEY } })
  await s3.send(new HeadBucketCommand({ Bucket: process.env.MINIO_BUCKET }), { abortSignal: AbortSignal.timeout(10_000) })
  console.log("backend remote PostgreSQL, Redis, and MinIO bucket reachable")
})().catch(() => { console.error("backend remote PostgreSQL, Redis, or MinIO bucket is unavailable"); process.exit(1) })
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
