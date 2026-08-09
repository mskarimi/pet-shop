#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { isIP } from "node:net";

const keyPattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
// PostgreSQL role identifiers are quoted by the reconciler. The canonical
// production roles deliberately use hyphenated application names.
const identifierPattern = /^[A-Za-z_][A-Za-z0-9_-]{0,62}$/;
const databaseNamePattern = /^[A-Za-z0-9_-]{1,63}$/;
const bucketPattern = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

function parseValue(raw, file, line) {
  if (!raw || !["'", '"'].includes(raw[0])) return raw;
  if (raw.length < 2 || raw.at(-1) !== raw[0]) throw new Error(`${file}:${line}: malformed quoted value`);
  const body = raw.slice(1, -1);
  return raw[0] === "'" ? body : body.replace(/\\(["\\])/g, "$1");
}

function readDotenv(file) {
  const values = new Map();
  for (const [index, raw] of readFileSync(file, "utf8").split(/\r?\n/).entries()) {
    if (!raw.trim() || raw.trimStart().startsWith("#")) continue;
    const separator = raw.indexOf("=");
    const key = raw.slice(0, separator);
    if (separator < 1 || !keyPattern.test(key)) throw new Error(`${file}:${index + 1}: malformed dotenv key`);
    const value = parseValue(raw.slice(separator + 1), file, index + 1);
    // Immutable operator files sometimes repeat unrelated keys; the final definition
    // mirrors dotenv's normal last-definition-wins behavior without rewriting input.
    values.set(key, value);
  }
  return values;
}

if (process.argv[2] === "--get") {
  const [key, file] = process.argv.slice(3);
  if (!key || !file || !readDotenv(file).get(key)) throw new Error(`${key || "key"}=missing`);
  process.stdout.write(`${readDotenv(file).get(key)}\n`);
  process.exit(0);
}
const files = process.argv.slice(2);
if (!files.length) throw new Error("usage: runtime-env.mjs <dotenv-file> [...]");
const values = new Map();
for (const file of files) for (const [key, value] of readDotenv(file)) {
  // The first file is authoritative; supplemental immutable inputs fill only
  // absent values and must never override current deployment configuration.
  if (!values.has(key)) values.set(key, value);
}
const required = [
  "INFRASTRUCTURE_VPS_PRIVATE_IP", "APPLICATION_VPS_PRIVATE_IP",
  "POSTGRES_SUPERUSER_PASSWORD", "MEDUSA_DB_USER", "MEDUSA_DB_PASSWORD", "MEDUSA_DATABASE_URL",
  "STRAPI_DB_USER", "STRAPI_DB_PASSWORD", "STRAPI_DATABASE_URL", "MINIO_ROOT_USER", "MINIO_ROOT_PASSWORD",
  "MINIO_MEDUSA_ACCESS_KEY", "MINIO_MEDUSA_SECRET_KEY", "MINIO_STRAPI_ACCESS_KEY", "MINIO_STRAPI_SECRET_KEY",
  "MINIO_MEDUSA_BUCKET", "MINIO_STRAPI_BUCKET", "REDIS_PASSWORD",
];
const missing = required.filter((key) => !values.get(key));
if (missing.length) {
  for (const key of missing) {
    const purpose = key === "REDIS_PASSWORD"
      ? "authenticated private Medusa Redis connection"
      : "Infrastructure VPS deployment runtime";
    console.error(`[BLOCKED] ${key}\nRequired for: ${purpose}`);
  }
  process.exit(1);
}
for (const key of ["INFRASTRUCTURE_VPS_PRIVATE_IP", "APPLICATION_VPS_PRIVATE_IP"]) if (isIP(values.get(key)) !== 4) throw new Error(`${key}=must-be-an-IPv4-address`);
for (const key of ["MEDUSA_DB_USER", "STRAPI_DB_USER"]) if (!identifierPattern.test(values.get(key))) throw new Error(`${key}=invalid-identifier`);
for (const key of ["MINIO_MEDUSA_BUCKET", "MINIO_STRAPI_BUCKET"]) if (!bucketPattern.test(values.get(key))) throw new Error(`${key}=invalid-bucket-name`);
if (values.get("REDIS_PASSWORD").length < 32) {
  console.error("[BLOCKED] REDIS_PASSWORD\nRequired for: a strong authenticated private Medusa Redis connection (minimum 32 characters)");
  process.exit(1);
}
function databaseName(key) {
  const url = new URL(values.get(key));
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.pathname || url.pathname === "/") throw new Error(`${key}=invalid-postgresql-url`);
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!databaseNamePattern.test(name)) throw new Error(`${key}=database-name-is-invalid`);
  return name;
}
values.set("MEDUSA_DATABASE_NAME", databaseName("MEDUSA_DATABASE_URL"));
values.set("STRAPI_DATABASE_NAME", databaseName("STRAPI_DATABASE_URL"));
if (values.get("MEDUSA_DATABASE_NAME") === values.get("STRAPI_DATABASE_NAME")) throw new Error("database names must differ");
const output = [
  "INFRASTRUCTURE_VPS_PRIVATE_IP", "APPLICATION_VPS_PRIVATE_IP",
  "POSTGRES_SUPERUSER_PASSWORD", "MEDUSA_DB_USER", "MEDUSA_DB_PASSWORD", "MEDUSA_DATABASE_NAME",
  "STRAPI_DB_USER", "STRAPI_DB_PASSWORD", "STRAPI_DATABASE_NAME", "MINIO_ROOT_USER", "MINIO_ROOT_PASSWORD",
  "MINIO_MEDUSA_ACCESS_KEY", "MINIO_MEDUSA_SECRET_KEY", "MINIO_STRAPI_ACCESS_KEY", "MINIO_STRAPI_SECRET_KEY",
  "MINIO_MEDUSA_BUCKET", "MINIO_STRAPI_BUCKET", "REDIS_PASSWORD",
].map((key) => `${key}='${values.get(key).replaceAll("'", "'\\''")}'`);
output.push(`MINIO_IMAGE='${values.get("MINIO_IMAGE") || "quay.io/minio/minio:latest"}'`);
output.push(`MINIO_MC_IMAGE='${values.get("MINIO_MC_IMAGE") || "quay.io/minio/mc:latest"}'`);
output.push(`REDIS_IMAGE='${values.get("REDIS_IMAGE") || "redis:7.4.2-alpine"}'`);
process.stdout.write(`${output.join("\n")}\n`);
