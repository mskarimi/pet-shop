#!/usr/bin/env bash
set -Eeuo pipefail

infrastructure_file="${INFRASTRUCTURE_ENV_FILE:-/opt/pet-shop-application/.env.infrastructure}"
test -f "$infrastructure_file" || { echo "infrastructure handoff missing" >&2; exit 1; }
read_env_value() {
  python3 "$(dirname "$0")/dotenv.py" --file "$infrastructure_file" --get "$1"
}

export MEDUSA_DATABASE_URL="$(read_env_value MEDUSA_DATABASE_URL)"
export STRAPI_DATABASE_URL="$(read_env_value STRAPI_DATABASE_URL)"
export MEDUSA_REDIS_URL="$(read_env_value MEDUSA_REDIS_URL)"
export MINIO_S3_ENDPOINT="$(read_env_value MINIO_S3_ENDPOINT)"
export MEDUSA_MINIO_ACCESS_KEY="$(read_env_value MEDUSA_MINIO_ACCESS_KEY)"
export MEDUSA_MINIO_SECRET_KEY="$(read_env_value MEDUSA_MINIO_SECRET_KEY)"
export STRAPI_MINIO_ACCESS_KEY="$(read_env_value STRAPI_MINIO_ACCESS_KEY)"
export STRAPI_MINIO_SECRET_KEY="$(read_env_value STRAPI_MINIO_SECRET_KEY)"
export MINIO_MEDUSA_BUCKET="$(read_env_value MINIO_MEDUSA_BUCKET)"
export MINIO_STRAPI_BUCKET="$(read_env_value MINIO_STRAPI_BUCKET)"
for endpoint in 5432 6379 9000; do timeout 5 bash -c "</dev/tcp/10.0.0.107/$endpoint" >/dev/null; done
docker run --rm --network host -e MEDUSA_DATABASE_URL -e STRAPI_DATABASE_URL postgres:16-alpine sh -ec 'psql "$MEDUSA_DATABASE_URL" -Atqc "SELECT current_database(), current_user, 1" >/dev/null; psql "$STRAPI_DATABASE_URL" -Atqc "SELECT current_database(), current_user, 1" >/dev/null'
python3 - <<'PY'
import os
import subprocess
from urllib.parse import unquote, urlsplit

url = urlsplit(os.environ["MEDUSA_REDIS_URL"])
if url.scheme not in {"redis", "rediss"} or not url.hostname or not url.password:
    raise SystemExit("MEDUSA_REDIS_URL=invalid")
if url.username not in (None, ""):
    raise SystemExit("MEDUSA_REDIS_URL=unexpected-acl-username")
env = os.environ.copy()
env["REDISCLI_AUTH"] = unquote(url.password)
completed = subprocess.run(
    ["docker", "run", "--rm", "--network", "host", "-e", "REDISCLI_AUTH", "redis:7-alpine",
     "redis-cli", "-h", url.hostname, "-p", str(url.port or 6379), "PING"],
    env=env, capture_output=True, text=True,
)
if completed.returncode or completed.stdout.strip() != "PONG":
    raise SystemExit("Redis authentication check failed")
PY
docker run --rm --network host --entrypoint /bin/sh -e MINIO_S3_ENDPOINT -e MEDUSA_MINIO_ACCESS_KEY -e MEDUSA_MINIO_SECRET_KEY -e STRAPI_MINIO_ACCESS_KEY -e STRAPI_MINIO_SECRET_KEY -e MINIO_MEDUSA_BUCKET -e MINIO_STRAPI_BUCKET minio/mc:RELEASE.2025-03-12T17-29-24Z -ec 'mc alias set medusa "$MINIO_S3_ENDPOINT" "$MEDUSA_MINIO_ACCESS_KEY" "$MEDUSA_MINIO_SECRET_KEY" >/dev/null; mc alias set strapi "$MINIO_S3_ENDPOINT" "$STRAPI_MINIO_ACCESS_KEY" "$STRAPI_MINIO_SECRET_KEY" >/dev/null; mc ls "medusa/$MINIO_MEDUSA_BUCKET" >/dev/null; mc ls "strapi/$MINIO_STRAPI_BUCKET" >/dev/null; ! mc ls "medusa/$MINIO_STRAPI_BUCKET" >/dev/null 2>&1; ! mc ls "strapi/$MINIO_MEDUSA_BUCKET" >/dev/null 2>&1'
echo "private infrastructure authentication checks passed"
