#!/usr/bin/env bash
set -Eeuo pipefail

infrastructure_file="${INFRASTRUCTURE_ENV_FILE:-/opt/pet-shop-application/.env.infrastructure}"
test -f "$infrastructure_file" || { echo "infrastructure handoff missing" >&2; exit 1; }
set +x
set -a
# shellcheck disable=SC1090
source "$infrastructure_file"
set +a
for endpoint in 5432 6379 9000; do timeout 5 bash -c "</dev/tcp/10.0.0.107/$endpoint" >/dev/null; done
docker run --rm --network host -e MEDUSA_DATABASE_URL -e STRAPI_DATABASE_URL postgres:16-alpine sh -ec 'psql "$MEDUSA_DATABASE_URL" -Atqc "SELECT current_database(), current_user, 1" >/dev/null; psql "$STRAPI_DATABASE_URL" -Atqc "SELECT current_database(), current_user, 1" >/dev/null'
docker run --rm --network host -e MEDUSA_REDIS_URL redis:7-alpine sh -ec 'redis-cli -u "$MEDUSA_REDIS_URL" ping | grep -qx PONG'
docker run --rm --network host -e MINIO_S3_ENDPOINT -e MEDUSA_MINIO_ACCESS_KEY -e MEDUSA_MINIO_SECRET_KEY -e STRAPI_MINIO_ACCESS_KEY -e STRAPI_MINIO_SECRET_KEY -e MINIO_MEDUSA_BUCKET -e MINIO_STRAPI_BUCKET minio/mc:RELEASE.2025-03-12T17-29-24Z sh -ec 'mc alias set medusa "$MINIO_S3_ENDPOINT" "$MEDUSA_MINIO_ACCESS_KEY" "$MEDUSA_MINIO_SECRET_KEY" >/dev/null; mc alias set strapi "$MINIO_S3_ENDPOINT" "$STRAPI_MINIO_ACCESS_KEY" "$STRAPI_MINIO_SECRET_KEY" >/dev/null; mc ls "medusa/$MINIO_MEDUSA_BUCKET" >/dev/null; mc ls "strapi/$MINIO_STRAPI_BUCKET" >/dev/null; ! mc ls "medusa/$MINIO_STRAPI_BUCKET" >/dev/null 2>&1; ! mc ls "strapi/$MINIO_MEDUSA_BUCKET" >/dev/null 2>&1'
echo "private infrastructure authentication checks passed"
