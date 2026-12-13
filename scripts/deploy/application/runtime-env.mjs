#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { isIP } from "node:net";

const keyPattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
const runtimeRequired = [
  "MEDUSA_DATABASE_URL", "STRAPI_DATABASE_URL", "MINIO_S3_ENDPOINT", "MINIO_PROXY_HOST", "MINIO_PROXY_SCHEME", "MINIO_PROXY_PORT",
  "MEDUSA_MINIO_ACCESS_KEY", "MEDUSA_MINIO_SECRET_KEY", "STRAPI_MINIO_ACCESS_KEY", "STRAPI_MINIO_SECRET_KEY", "MINIO_MEDUSA_BUCKET", "MINIO_STRAPI_BUCKET",
  "APP_PUBLIC_URL", "CMS_PUBLIC_URL", "PUBLIC_DOMAIN", "WWW_DOMAIN", "PANEL_DOMAIN", "CMS_DOMAIN", "STORE_CORS", "ADMIN_CORS", "AUTH_CORS",
  "MEDUSA_JWT_SECRET", "MEDUSA_COOKIE_SECRET", "OTP_HASH_SECRET", "SMS_PROVIDER", "PAYMENT_PROVIDER_MODE", "SEP_PROVIDER_MODE", "SEP_LIVE_ADMISSION", "SEP_ADMISSION_PAUSED", "WALLET_TOP_UP_SEP_LIVE_ADMISSION", "WALLET_TOP_UP_SEP_ADMISSION_PAUSED",
  "APPLICATION_VPS_PRIVATE_IP", "INFRASTRUCTURE_VPS_PRIVATE_IP",
  "REDIS_URL",
  "BACKEND_PUBLIC_URL", "MEDUSA_FILE_PUBLIC_URL", "STRAPI_MEDIA_PUBLIC_URL", "STRAPI_REVALIDATE_SECRET", "STRAPI_VIEW_INCREMENT_SECRET",
  "STRAPI_APP_KEYS", "STRAPI_API_TOKEN_SALT", "STRAPI_ADMIN_JWT_SECRET", "STRAPI_TRANSFER_TOKEN_SALT", "STRAPI_JWT_SECRET", "STRAPI_ENCRYPTION_KEY",
  "NGINX_IMAGE", "NGINX_PHASE", "ACME_WEBROOT", "SSL_CERTIFICATE_HOST_DIR", "SSL_CERTIFICATE_PATH", "SSL_CERTIFICATE_KEY_PATH",
];
const deploymentRequired = ["APPLICATION_VPS_PUBLIC_HOST", "APPLICATION_VPS_SSH_USER", "APPLICATION_VPS_SSH_PORT", "APPLICATION_VPS_PRIVATE_IP", "INFRASTRUCTURE_VPS_PRIVATE_IP"];
const deploymentOnly = new Set(["DEPLOYMENT_GIT_REPOSITORY", "DEPLOYMENT_GIT_BRANCH", "DEPLOYMENT_GIT_REF", "DEPLOYMENT_GIT_COMMIT", ...deploymentRequired]);
const runtimeOptional = ["JIBIMO_API_KEY", "SEP_TERMINAL_CODE", "SEP_EVIDENCE_OPERATOR_IDS", "WALLET_ADJUSTMENT_OPERATOR_IDS", "WALLET_TOP_UP_SEP_MIN_AMOUNT", "WALLET_TOP_UP_SEP_MAX_AMOUNT", "WALLET_TOP_UP_SEP_RATE_LIMIT_MAX", "WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS", "KAVENEGAR_API_KEY", "KAVENEGAR_OTP_TEMPLATE", "KAVENEGAR_REQUEST_TIMEOUT_MS", "STRAPI_DATABASE_SSL", "STRAPI_DATABASE_SSL_REJECT_UNAUTHORIZED", "MINIO_REGION", "IMAGE_TAG", "BACKEND_IMAGE_TAG", "BACKEND_MIGRATION_IMAGE_TAG", "CMS_IMAGE_TAG", "STOREFRONT_IMAGE_TAG"];
const deploymentControl = [
  "APPLICATION_VPS_PRIVATE_IP", "APPLICATION_VPS_PUBLIC_IP", "INFRASTRUCTURE_VPS_PRIVATE_IP",
  "DEPLOYMENT_GIT_REPOSITORY", "DEPLOYMENT_GIT_BRANCH", "DEPLOYMENT_GIT_REF", "DEPLOYMENT_GIT_COMMIT",
  "LETSENCRYPT_EMAIL",
];

function parseValue(raw, file, line) {
  if (!raw || !["'", '"'].includes(raw[0])) return raw;
  if (raw.length < 2 || raw.at(-1) !== raw[0]) throw new Error(`${file}:${line}: malformed dotenv value`);
  const body = raw.slice(1, -1);
  return raw[0] === "'" ? body : body.replace(/\\(["\\])/g, "$1");
}
function readDotenv(file) {
  const output = new Map();
  for (const [index, raw] of readFileSync(file, "utf8").split(/\r?\n/).entries()) {
    if (!raw.trim() || raw.trimStart().startsWith("#")) continue;
    const separator = raw.indexOf("=");
    const key = raw.slice(0, separator);
    if (separator < 1 || !keyPattern.test(key)) throw new Error(`${file}:${index + 1}: malformed dotenv key`);
    output.set(key, parseValue(raw.slice(separator + 1), file, index + 1));
  }
  return output;
}
function merged(files) {
  const values = new Map();
  for (const file of files) for (const [key, value] of readDotenv(file)) if (!values.has(key)) values.set(key, value);
  return values;
}
function required(values, keys, purpose) {
  const missing = keys.filter((key) => !values.get(key) || values.get(key).includes("${"));
  if (missing.length) {
    for (const key of missing) console.error(`[BLOCKED] ${key}\nRequired for: ${purpose}`);
    process.exit(1);
  }
}
function shellValue(value) { return `'${value.replaceAll("'", "'\\''")}'`; }
function setIfMissing(values, key, value) { if (!values.get(key) && value) values.set(key, value); }
function isRfc1918(value) {
  const octets = value.split(".").map(Number);
  return octets[0] === 10 || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 192 && octets[1] === 168);
}
function deriveDatabasePrivateHost(values, key, host) {
  const value = values.get(key);
  if (!value || !host) return;
  let url;
  try { url = new URL(value); }
  catch { throw new Error(`[BLOCKED] ${key}\nRequired for: a valid private Infrastructure PostgreSQL connection URL`); }
  // Database credentials and database names are operator-owned handoff data,
  // but the host is topology data. Always derive it from the authoritative
  // Infrastructure private address so a stale former-VPS address cannot be
  // deployed into Application runtime.
  url.hostname = host;
  values.set(key, url.toString());
}
function assertPrivateServiceRouting(values) {
  const infra = values.get("INFRASTRUCTURE_VPS_PRIVATE_IP");
  const databaseRules = [["MEDUSA_DATABASE_URL", "pet-shop-backend", "pet-shop-backend"], ["STRAPI_DATABASE_URL", "pet-shop-strapi", "pet-shop-strapi"]];
  for (const [key, username, database] of databaseRules) {
    let url;
    try { url = new URL(values.get(key)); }
    catch { throw new Error(`[BLOCKED] ${key}\nRequired for: private Infrastructure PostgreSQL routing`); }
    if (url.hostname !== infra || (url.port && url.port !== "5432") || decodeURIComponent(url.username) !== username || decodeURIComponent(url.pathname.slice(1)) !== database) {
      throw new Error(`[BLOCKED] ${key}\nRequired for: canonical private ${database} PostgreSQL routing`);
    }
  }
  let redis; let minio;
  try { redis = new URL(values.get("REDIS_URL")); minio = new URL(values.get("MINIO_S3_ENDPOINT")); }
  catch { throw new Error("[BLOCKED] private Infrastructure Redis/MinIO URL\nRequired for: Application runtime service routing"); }
  if (redis.protocol !== "redis:" || redis.hostname !== infra || redis.port !== "6379") throw new Error("[BLOCKED] REDIS_URL\nRequired for: private Infrastructure Redis routing");
  if (minio.protocol !== "http:" || minio.hostname !== infra || minio.port !== "9000" || values.get("MINIO_PROXY_HOST") !== infra || values.get("MINIO_PROXY_PORT") !== "9000") {
    throw new Error("[BLOCKED] MINIO_S3_ENDPOINT/MINIO_PROXY_HOST\nRequired for: private Infrastructure MinIO routing");
  }
}
function validDomain(value) { return typeof value === "string" && value.length <= 253 && value.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)); }
function validateWalletTopUpSepConfig(values) {
  const parsePositiveInt = (key, min, max, purpose) => {
    const raw = values.get(key);
    if (raw === undefined || raw === "") return null;
    if (!/^[1-9]\d*$/.test(raw)) throw new Error(`[BLOCKED] ${key}\nRequired for: ${purpose}`);
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
      throw new Error(`[BLOCKED] ${key}\nRequired for: ${purpose}`);
    }
    return parsed;
  };

  const operators = values.get("WALLET_ADJUSTMENT_OPERATOR_IDS");
  if (operators !== undefined && operators !== "") {
    const entries = operators.split(",").map((entry) => entry.trim());
    if (!entries.length || entries.some((entry) => !/^[A-Za-z0-9_.-]{1,128}$/.test(entry))) {
      throw new Error("[BLOCKED] WALLET_ADJUSTMENT_OPERATOR_IDS\nRequired for: comma-separated wallet financial adjustment operator IDs");
    }
  }

  const minAmount = parsePositiveInt(
    "WALLET_TOP_UP_SEP_MIN_AMOUNT",
    10_000,
    1_000_000_000,
    "integer Rial minimum SEP wallet top-up amount between 10000 and 1000000000",
  );
  const maxAmount = parsePositiveInt(
    "WALLET_TOP_UP_SEP_MAX_AMOUNT",
    10_000,
    1_000_000_000,
    "integer Rial maximum SEP wallet top-up amount between 10000 and 1000000000",
  );
  if ((minAmount ?? 10_000) > (maxAmount ?? 1_000_000_000)) {
    throw new Error("[BLOCKED] WALLET_TOP_UP_SEP_MIN_AMOUNT/WALLET_TOP_UP_SEP_MAX_AMOUNT\nRequired for: minimum top-up amount not exceeding maximum");
  }

  parsePositiveInt(
    "WALLET_TOP_UP_SEP_RATE_LIMIT_MAX",
    1,
    2_147_483_647,
    "positive integer SEP wallet top-up rate limit max requests",
  );
  parsePositiveInt(
    "WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS",
    1,
    2_147_483_647,
    "positive integer SEP wallet top-up rate limit window in milliseconds",
  );
}
function validateSmsProvider(values) {
  const provider = values.get("SMS_PROVIDER");
  if (provider !== "kavenegar") throw new Error("[BLOCKED] SMS_PROVIDER\nRequired for: production Kavenegar OTP delivery");
  required(values, ["KAVENEGAR_API_KEY", "KAVENEGAR_OTP_TEMPLATE"], "Kavenegar OTP delivery");
  if (values.get("KAVENEGAR_OTP_TEMPLATE") !== "pawslandotp") throw new Error("[BLOCKED] KAVENEGAR_OTP_TEMPLATE\nRequired for: the operator-configured pawslandotp OTP template");
  const timeout = values.get("KAVENEGAR_REQUEST_TIMEOUT_MS");
  if (timeout && (!/^\d+$/.test(timeout) || !Number.isSafeInteger(Number(timeout)) || Number(timeout) <= 0 || Number(timeout) > 2147483647)) throw new Error("[BLOCKED] KAVENEGAR_REQUEST_TIMEOUT_MS\nRequired for: a positive Kavenegar request timeout no greater than 2147483647 ms");
}
function derive(values) {
  setIfMissing(values, "MEDUSA_MINIO_ACCESS_KEY", values.get("MINIO_MEDUSA_ACCESS_KEY"));
  setIfMissing(values, "MEDUSA_MINIO_SECRET_KEY", values.get("MINIO_MEDUSA_SECRET_KEY"));
  setIfMissing(values, "STRAPI_MINIO_ACCESS_KEY", values.get("MINIO_STRAPI_ACCESS_KEY"));
  setIfMissing(values, "STRAPI_MINIO_SECRET_KEY", values.get("MINIO_STRAPI_SECRET_KEY"));
  const infra = values.get("INFRASTRUCTURE_VPS_PRIVATE_IP");
  if (infra) {
    deriveDatabasePrivateHost(values, "MEDUSA_DATABASE_URL", infra);
    deriveDatabasePrivateHost(values, "STRAPI_DATABASE_URL", infra);
    setIfMissing(values, "MINIO_S3_ENDPOINT", `http://${infra}:9000`);
    setIfMissing(values, "MINIO_PROXY_HOST", infra);
  }
  if (infra && values.get("REDIS_PASSWORD")) {
    setIfMissing(values, "REDIS_URL", `redis://:${encodeURIComponent(values.get("REDIS_PASSWORD"))}@${infra}:6379/0`);
  }
  setIfMissing(values, "MINIO_PROXY_SCHEME", "http");
  setIfMissing(values, "MINIO_PROXY_PORT", "9000");
  setIfMissing(values, "MINIO_REGION", "us-east-1");
  const domain = values.get("MAIN_DOMAIN");
  const panelDomain = values.get("MEDUSA_PANEL_DOMAIN");
  const cmsDomain = values.get("STRAPI_PANEL_DOMAIN");
  values.set("PUBLIC_DOMAIN", domain);
  values.set("PANEL_DOMAIN", panelDomain);
  values.set("CMS_DOMAIN", cmsDomain);
  if (domain) {
    setIfMissing(values, "WWW_DOMAIN", `www.${domain}`);
    const app = `https://${domain}`;
    const www = `https://www.${domain}`;
    const panelUrl = `https://${panelDomain}`;
    values.set("APP_PUBLIC_URL", app);
    values.set("CMS_PUBLIC_URL", `https://${cmsDomain}`);
    values.set("STORE_CORS", `${app},${www}`);
    values.set("ADMIN_CORS", panelUrl);
    values.set("AUTH_CORS", `${app},${www},${panelUrl}`);
    values.set("BACKEND_PUBLIC_URL", panelUrl);
    values.set("MEDUSA_FILE_PUBLIC_URL", `${app}/media/medusa`);
    values.set("STRAPI_MEDIA_PUBLIC_URL", `${app}/media/strapi`);
    values.set("SSL_CERTIFICATE_PATH", `/etc/nginx/certs/live/${domain}/fullchain.pem`);
    values.set("SSL_CERTIFICATE_KEY_PATH", `/etc/nginx/certs/live/${domain}/privkey.pem`);
  }
  setIfMissing(values, "SMS_PROVIDER", "kavenegar");
  setIfMissing(values, "PAYMENT_PROVIDER_MODE", "disabled");
  setIfMissing(values, "SEP_PROVIDER_MODE", "disabled");
  setIfMissing(values, "SEP_LIVE_ADMISSION", "false");
  setIfMissing(values, "SEP_ADMISSION_PAUSED", "false");
  setIfMissing(values, "WALLET_TOP_UP_SEP_LIVE_ADMISSION", "false");
  setIfMissing(values, "WALLET_TOP_UP_SEP_ADMISSION_PAUSED", "false");
  setIfMissing(values, "NGINX_IMAGE", "nginx:1.30.9-alpine");
  setIfMissing(values, "NGINX_PHASE", "bootstrap");
  setIfMissing(values, "ACME_WEBROOT", "/opt/pet-shop-application/acme");
  setIfMissing(values, "SSL_CERTIFICATE_HOST_DIR", "/etc/letsencrypt");
  for (const key of ["BACKEND_IMAGE_TAG", "BACKEND_MIGRATION_IMAGE_TAG", "CMS_IMAGE_TAG", "STOREFRONT_IMAGE_TAG"]) setIfMissing(values, key, values.get("IMAGE_TAG"));
}

const args = process.argv.slice(2);
if (args[0] === "--get") {
  const [key, file] = args.slice(1);
  const value = key && file ? readDotenv(file).get(key) : undefined;
  if (!value) throw new Error(`${key || "key"}=missing`);
  process.stdout.write(`${value}\n`);
  process.exit(0);
}
const render = args[0] === "--render";
const renderControl = args[0] === "--render-control";
const files = render || renderControl ? args.slice(1) : args;
if (!files.length) throw new Error("usage: runtime-env.mjs [--render] <dotenv-file> [...]");
const values = merged(files);
if (renderControl) {
  required(values, ["APPLICATION_VPS_PRIVATE_IP", "INFRASTRUCTURE_VPS_PRIVATE_IP"], "Application VPS deployment control");
  const control = deploymentControl.filter((key) => values.get(key)).map((key) => [key, values.get(key)]);
  process.stdout.write(`${control.map(([key, value]) => `${key}=${shellValue(value)}`).join("\n")}\n`);
  process.exit(0);
}
required(values, deploymentRequired, "Application VPS deployment connection/source");
required(values, ["REDIS_PASSWORD"], "authenticated private Medusa Redis connection");
required(values, ["MAIN_DOMAIN", "MEDUSA_PANEL_DOMAIN", "STRAPI_PANEL_DOMAIN"], "canonical Application public-domain topology");
for (const key of ["MAIN_DOMAIN", "MEDUSA_PANEL_DOMAIN", "STRAPI_PANEL_DOMAIN"]) {
  if (!validDomain(values.get(key))) throw new Error(`[BLOCKED] ${key}\nRequired for: a valid canonical Application hostname`);
}
if (!isIP(values.get("APPLICATION_VPS_PRIVATE_IP")) || !isIP(values.get("INFRASTRUCTURE_VPS_PRIVATE_IP")) || !isRfc1918(values.get("APPLICATION_VPS_PRIVATE_IP")) || !isRfc1918(values.get("INFRASTRUCTURE_VPS_PRIVATE_IP"))) throw new Error("[BLOCKED] VPS private addresses must be RFC1918 IPv4");
derive(values);
validateSmsProvider(values);
if (!["disabled", "real"].includes(values.get("SEP_PROVIDER_MODE"))) throw new Error("[BLOCKED] SEP_PROVIDER_MODE");
for (const key of ["SEP_LIVE_ADMISSION", "SEP_ADMISSION_PAUSED", "WALLET_TOP_UP_SEP_LIVE_ADMISSION", "WALLET_TOP_UP_SEP_ADMISSION_PAUSED"]) {
  if (!["true", "false"].includes(values.get(key))) throw new Error(`[BLOCKED] ${key}`);
}
if (values.get("SEP_PROVIDER_MODE") === "real") {
  required(values, ["JIBIMO_API_KEY", "SEP_TERMINAL_CODE"], "backend SEP registration");
}
validateWalletTopUpSepConfig(values);
assertPrivateServiceRouting(values);
if (!render) {
  required(values, runtimeRequired, "protected Application runtime environment");
  const phase = values.get("NGINX_PHASE");
  if (!["bootstrap", "production"].includes(phase)) throw new Error("[BLOCKED] NGINX_PHASE\nRequired for: Nginx bootstrap or production TLS mode");
  process.stdout.write("[PASS] Application deployment inputs are complete\n");
  process.exit(0);
}
required(values, runtimeRequired, "protected Application runtime environment");
const allowed = new Set([...runtimeRequired, ...runtimeOptional]);
const runtime = [...values].filter(([key]) => allowed.has(key));
process.stdout.write(`${runtime.map(([key, value]) => `${key}=${shellValue(value)}`).join("\n")}\n`);
