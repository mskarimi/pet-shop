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
    value="$(python3 "$(dirname "$0")/dotenv.py" --file "$file" --get "$key")" || { echo "$key=missing"; status=1; continue; }
    if [[ -n "$value" ]]; then echo "$key=present"; else echo "$key=missing"; status=1; fi
  done
  return "$status"
}

check_file "$infrastructure_file" MEDUSA_DATABASE_URL STRAPI_DATABASE_URL MEDUSA_REDIS_URL MINIO_S3_ENDPOINT MEDUSA_MINIO_ACCESS_KEY MEDUSA_MINIO_SECRET_KEY STRAPI_MINIO_ACCESS_KEY STRAPI_MINIO_SECRET_KEY MINIO_MEDUSA_BUCKET MINIO_STRAPI_BUCKET MINIO_PROXY_HOST MINIO_PROXY_SCHEME MINIO_PROXY_PORT
check_file "$production_file" BACKEND_IMAGE BACKEND_MIGRATION_IMAGE BACKEND_MIGRATION_DEBUG_IMAGE STOREFRONT_IMAGE CMS_IMAGE NGINX_IMAGE APP_PUBLIC_URL CMS_PUBLIC_URL PUBLIC_DOMAIN WWW_DOMAIN PANEL_DOMAIN CMS_DOMAIN STORE_CORS ADMIN_CORS AUTH_CORS MEDUSA_JWT_SECRET MEDUSA_COOKIE_SECRET OTP_HASH_SECRET SMS_PROVIDER PAYMENT_PROVIDER_MODE NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY STRAPI_API_TOKEN STRAPI_REVALIDATE_SECRET STRAPI_VIEW_INCREMENT_SECRET STRAPI_APP_KEYS STRAPI_API_TOKEN_SALT STRAPI_ADMIN_JWT_SECRET STRAPI_TRANSFER_TOKEN_SALT STRAPI_JWT_SECRET STRAPI_ENCRYPTION_KEY SSL_CERTIFICATE_HOST_DIR ACME_WEBROOT BACKEND_PUBLIC_URL STOREFRONT_PAYMENT_RESULT_URL NGINX_PHASE

phase="$(python3 "$(dirname "$0")/dotenv.py" --file "$production_file" --get NGINX_PHASE)"
[[ "$phase" == "bootstrap" || "$phase" == "production" ]] || { echo "NGINX_PHASE=must-be-bootstrap-or-production" >&2; exit 1; }
if [[ "$phase" == "production" ]]; then
  check_file "$production_file" SSL_CERTIFICATE_PATH SSL_CERTIFICATE_KEY_PATH
fi

for key in BACKEND_IMAGE BACKEND_MIGRATION_IMAGE BACKEND_MIGRATION_DEBUG_IMAGE STOREFRONT_IMAGE CMS_IMAGE NGINX_IMAGE; do
  image="$(python3 "$(dirname "$0")/dotenv.py" --file "$production_file" --get "$key")"
  [[ "$image" == *:* && "$image" != *:latest ]] || { echo "$key=must-use-an-explicit-non-latest-tag" >&2; exit 1; }
done
sms_provider="$(python3 "$(dirname "$0")/dotenv.py" --file "$production_file" --get SMS_PROVIDER)"
payment_mode="$(python3 "$(dirname "$0")/dotenv.py" --file "$production_file" --get PAYMENT_PROVIDER_MODE)"
[[ "$sms_provider" != "dev" ]] || { echo "SMS_PROVIDER=dev-is-not-allowed-for-production" >&2; exit 1; }
[[ "$payment_mode" != "mock" ]] || { echo "PAYMENT_PROVIDER_MODE=mock-is-not-allowed-for-production" >&2; exit 1; }
if [[ "$sms_provider" != "disabled" ]]; then
  check_file "$production_file" SMS_API_KEY SMS_SENDER
fi
