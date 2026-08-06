#!/usr/bin/env bash
set -Eeuo pipefail

root=/opt/pet-shop-application
mode="${1:-final}"
[[ "$mode" == "bootstrap" || "$mode" == "final" ]] || { echo "mode must be bootstrap or final" >&2; exit 1; }
infrastructure="$root/.env.infrastructure"
production="$root/.env.production"
runtime="$root/.env.runtime"
umask 077
declare -A values sources
required=(
  BACKEND_IMAGE BACKEND_MIGRATION_IMAGE BACKEND_MIGRATION_DEBUG_IMAGE STOREFRONT_IMAGE CMS_IMAGE NGINX_IMAGE
  MEDUSA_DATABASE_URL STRAPI_DATABASE_URL MEDUSA_REDIS_URL
  MINIO_S3_ENDPOINT MINIO_PROXY_HOST MINIO_PROXY_SCHEME MINIO_PROXY_PORT
  MEDUSA_MINIO_ACCESS_KEY MEDUSA_MINIO_SECRET_KEY STRAPI_MINIO_ACCESS_KEY STRAPI_MINIO_SECRET_KEY
  MINIO_MEDUSA_BUCKET MINIO_STRAPI_BUCKET
  APP_PUBLIC_URL CMS_PUBLIC_URL PUBLIC_DOMAIN WWW_DOMAIN PANEL_DOMAIN CMS_DOMAIN
  STORE_CORS ADMIN_CORS AUTH_CORS MEDUSA_JWT_SECRET MEDUSA_COOKIE_SECRET OTP_HASH_SECRET
  SMS_PROVIDER PAYMENT_PROVIDER_MODE NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
  BACKEND_PUBLIC_URL STOREFRONT_PAYMENT_RESULT_URL MEDUSA_FILE_PUBLIC_URL STRAPI_MEDIA_PUBLIC_URL
  STRAPI_API_TOKEN STRAPI_REVALIDATE_SECRET STRAPI_VIEW_INCREMENT_SECRET
  STRAPI_APP_KEYS STRAPI_API_TOKEN_SALT STRAPI_ADMIN_JWT_SECRET STRAPI_TRANSFER_TOKEN_SALT STRAPI_JWT_SECRET STRAPI_ENCRYPTION_KEY
  ACME_WEBROOT SSL_CERTIFICATE_HOST_DIR NGINX_PHASE
)

fail() { echo "$1" >&2; exit 1; }
valid_value() {
  [[ -n "$1" && "$1" != "CHANGE_ME" && "$1" != "REPLACE_ME" && "$1" != "placeholder" ]] \
    && [[ "$1" != *'${'* ]]
}
read_env_file() {
  local file="$1" line key value line_number=0
  test -f "$file" || fail "missing environment file: $file"
  while IFS= read -r line || [[ -n "$line" ]]; do
    line_number=$((line_number + 1))
    [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]] && continue
    [[ "$line" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || fail "invalid environment entry in $file at line $line_number"
    key="${BASH_REMATCH[1]}"
    value="$(python3 "$(dirname "$0")/dotenv.py" --file "$file" --allow-empty --get "$key")" || fail "invalid environment entry in $file"
    [[ "$value" != *'${'* ]] || fail "unresolved value for $key"
    if [[ ${values[$key]+_} && "${values[$key]}" != "$value" ]]; then
      fail "conflicting definition for $key"
    fi
    values["$key"]="$value"
    sources["$key"]="$file"
  done <"$file"
}

read_env_file "$infrastructure"
read_env_file "$production"
for key in "${required[@]}"; do
  [[ ${values[$key]+_} ]] || fail "$key=missing"
  if [[ "${values[$key]}" == "__PENDING_BOOTSTRAP__" ]]; then
    [[ "$mode" == "bootstrap" && ( "$key" == "NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY" || "$key" == "STRAPI_API_TOKEN" ) ]] || fail "$key=pending-not-permitted"
  elif [[ "${values[$key]}" == *'__'*'__'* || "${values[$key]}" == "placeholder" ]]; then
    fail "$key=unresolved"
  fi
  echo "$key=present"
done
[[ "${values[SMS_PROVIDER]}" == "disabled" || -n "${values[SMS_API_KEY]:-}" ]] || fail "SMS_API_KEY=missing-for-enabled-provider"
[[ "${values[SMS_PROVIDER]}" == "disabled" || -n "${values[SMS_SENDER]:-}" ]] || fail "SMS_SENDER=missing-for-enabled-provider"
[[ "${values[SMS_PROVIDER]}" != "dev" ]] || fail "SMS_PROVIDER=dev-is-not-allowed-for-production"
[[ "${values[PAYMENT_PROVIDER_MODE]}" != "mock" ]] || fail "PAYMENT_PROVIDER_MODE=mock-is-not-allowed-for-production"
if [[ "${values[NGINX_PHASE]}" == "production" ]]; then
  for key in SSL_CERTIFICATE_PATH SSL_CERTIFICATE_KEY_PATH; do
    [[ ${values[$key]+_} ]] || fail "$key=missing"
    echo "$key=present"
  done
fi
tmp="$(mktemp "$root/.env.runtime.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
for key in "${!values[@]}"; do printf '%s=%s\n' "$key" "${values[$key]}"; done | LC_ALL=C sort >"$tmp"
chmod 0600 "$tmp"
mv -f "$tmp" "$runtime"
trap - EXIT
echo "runtime environment generated (keys only)"
