#!/usr/bin/env bash
set -Eeuo pipefail

infrastructure_file="${1:-/opt/pet-shop-application/.env.infrastructure}"
production_file="${2:-/opt/pet-shop-application/.env.production}"

check_file() {
  local file="$1"
  shift
  test -f "$file" || { echo "missing: $file" >&2; return 1; }
  local key value status=0
  for key in "$@"; do
    value="$(awk -F= -v key="$key" '$1 == key { print substr($0, length($1) + 2); exit }' "$file")"
    if [[ -n "$value" ]]; then echo "$key=present"; else echo "$key=missing"; status=1; fi
  done
  return "$status"
}

check_file "$infrastructure_file" MEDUSA_DATABASE_URL STRAPI_DATABASE_URL MEDUSA_REDIS_URL MINIO_S3_ENDPOINT MEDUSA_MINIO_ACCESS_KEY MEDUSA_MINIO_SECRET_KEY STRAPI_MINIO_ACCESS_KEY STRAPI_MINIO_SECRET_KEY MINIO_MEDUSA_BUCKET MINIO_STRAPI_BUCKET MINIO_PROXY_HOST
check_file "$production_file" APP_PUBLIC_URL PUBLIC_DOMAIN STORE_CORS ADMIN_CORS AUTH_CORS MEDUSA_JWT_SECRET MEDUSA_COOKIE_SECRET OTP_HASH_SECRET SMS_PROVIDER SMS_API_KEY SMS_SENDER NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY STRAPI_API_TOKEN STRAPI_REVALIDATE_SECRET STRAPI_VIEW_INCREMENT_SECRET STRAPI_APP_KEYS STRAPI_API_TOKEN_SALT STRAPI_ADMIN_JWT_SECRET STRAPI_TRANSFER_TOKEN_SALT STRAPI_JWT_SECRET STRAPI_ENCRYPTION_KEY SSL_CERTIFICATE_PATH SSL_CERTIFICATE_KEY_PATH SSL_CERTIFICATE_HOST_DIR BACKEND_PUBLIC_URL STOREFRONT_PAYMENT_RESULT_URL
