#!/usr/bin/env bash
set -Eeuo pipefail
root=/opt/pet-shop-application
stage="$root/staging"
repo="$root/repository"
runtime="$root/runtime/.env.runtime"
inputs=("$stage/input-primary")
[[ -f "$stage/input-supplemental" ]] && inputs+=("$stage/input-supplemental")
key_file=""
getenv() { python3 "$stage/dotenv.py" --file "$stage/input-primary" --get "$1"; }
cleanup() { rm -f "$stage/input-primary" "$stage/input-supplemental" "$stage/runtime" "${key_file:-}"; }
trap cleanup EXIT
chmod 0600 "${inputs[@]}"

git_failure() {
  local output_file=$1
  if grep -Eqi 'authentication failed|repository not found|could not read Username|terminal prompts disabled|access denied' "$output_file"; then
    echo '[BLOCKED] Deployment repository authentication failed' >&2
  elif grep -Eqi 'could not resolve|failed to connect|connection timed out|network is unreachable|SSL certificate problem' "$output_file"; then
    echo '[BLOCKED] VPS GitHub HTTPS connectivity failed' >&2
  else
    echo '[BLOCKED] Deployment repository clone/fetch failed' >&2
  fi
  rm -f "$output_file"
  exit 1
}

if command -v ufw >/dev/null; then sudo ufw status verbose || true; fi
echo '[PASS] UFW inspected; no UFW mutation performed'
ip -4 -o addr show | awk '{print $4}' | cut -d/ -f1 | grep -Fx "$(getenv APPLICATION_VPS_PRIVATE_IP)" >/dev/null || { echo '[BLOCKED] Application private IP is not assigned'; exit 1; }
infra_ip="$(getenv INFRASTRUCTURE_VPS_PRIVATE_IP)"
ip route get "$infra_ip" >/dev/null || { echo '[BLOCKED] Infrastructure private route is unavailable'; exit 1; }
for port in 5432 9000; do timeout 5 bash -c "</dev/tcp/$infra_ip/$port" >/dev/null || { echo "[BLOCKED] Infrastructure private TCP $infra_ip:$port"; exit 1; }; done
echo '[PASS] Infrastructure PostgreSQL and MinIO private TCP connectivity'
ensure_docker() {
  if command -v docker >/dev/null && docker version >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then return; fi
  . /etc/os-release
  case "${ID:-}" in ubuntu|debian) ;; *) echo '[BLOCKED] compatible Docker Engine and Compose v2'; echo 'Required for: Application container deployment on this OS' >&2; exit 1 ;; esac
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq docker.io docker-compose-v2
  systemctl enable --now docker
  command -v docker >/dev/null && docker version >/dev/null && docker compose version >/dev/null || { echo '[BLOCKED] compatible Docker Engine and Compose v2'; exit 1; }
}
ensure_docker
echo '[PASS] Docker Engine and Compose v2 available'

git_url="$(getenv DEPLOYMENT_GIT_REPOSITORY)"
safe_url="$(python3 -c 'from urllib.parse import urlsplit,urlunsplit; import sys; u=urlsplit(sys.argv[1]); print(urlunsplit((u.scheme, u.hostname + ((":" + str(u.port)) if u.port else ""), u.path, u.query, u.fragment)))' "$git_url")"
ref="$(getenv DEPLOYMENT_GIT_REF 2>/dev/null || getenv DEPLOYMENT_GIT_COMMIT 2>/dev/null || getenv DEPLOYMENT_GIT_BRANCH 2>/dev/null || true)"
[[ -n "$ref" ]] || { echo '[BLOCKED] DEPLOYMENT_GIT_BRANCH/REF/COMMIT'; echo 'Required for: deterministic Application source selection'; exit 1; }
if [[ -d "$repo/.git" ]]; then
  if ! git -C "$repo" diff --quiet || ! git -C "$repo" diff --cached --quiet; then
    test -z "$(find "$repo" -mindepth 1 -maxdepth 1 ! -name .git -print -quit)" || { echo '[BLOCKED] deployment-managed checkout has local changes'; exit 1; }
  fi
  branch="$(git -C "$repo" branch --show-current)"
  configured_branch="$(getenv DEPLOYMENT_GIT_BRANCH 2>/dev/null || true)"
  [[ -n "$configured_branch" ]] || { echo '[BLOCKED] DEPLOYMENT_GIT_BRANCH'; echo 'Required for: safe update of an existing operator-managed checkout' >&2; exit 1; }
  [[ "$branch" == "$configured_branch" ]] || { echo '[BLOCKED] existing checkout branch differs from DEPLOYMENT_GIT_BRANCH'; exit 1; }
  git_error="$(mktemp)"; chmod 0600 "$git_error"
  git -C "$repo" fetch --prune origin >/dev/null 2>"$git_error" || git_failure "$git_error"
  git -C "$repo" merge --ff-only "origin/$configured_branch" >/dev/null 2>"$git_error" || git_failure "$git_error"
  rm -f "$git_error"
else
  [[ ! -e "$repo" ]] || { echo '[BLOCKED] repository path exists but is not a Git checkout'; exit 1; }
  git_error="$(mktemp)"; chmod 0600 "$git_error"
  git clone --no-checkout "$git_url" "$repo" >/dev/null 2>"$git_error" || git_failure "$git_error"
  git -C "$repo" remote set-url origin "$safe_url"
  git_error="$(mktemp)"; chmod 0600 "$git_error"
  git -C "$repo" -c remote.origin.url="$git_url" fetch --prune origin "$ref" >/dev/null 2>"$git_error" || git_failure "$git_error"
fi
if [[ -n "${configured_branch:-}" ]]; then
  echo '[PASS] existing operator-managed repository remote preserved and source fast-forwarded'
else
  ! git -C "$repo" remote -v | grep -q '@' || { echo '[BLOCKED] Git credential persisted in remote metadata'; exit 1; }
  git -C "$repo" checkout --detach FETCH_HEAD >/dev/null
  echo '[PASS] deployment repository authenticated and credential-free remote verified'
fi

install -d -m 0700 "$root/runtime" "$root/logs"
install -m 0600 "$stage/runtime" "$runtime"
printf "IMAGE_TAG='source-%s'\n" "$(git -C "$repo" rev-parse --short=12 HEAD)" >>"$runtime"
chmod 0600 "$runtime"
set -a
. "$runtime"
set +a
install -d -m 0755 "$ACME_WEBROOT" "$SSL_CERTIFICATE_HOST_DIR"
if [[ -f "$SSL_CERTIFICATE_HOST_DIR/live/$PUBLIC_DOMAIN/fullchain.pem" && -f "$SSL_CERTIFICATE_HOST_DIR/live/$PUBLIC_DOMAIN/privkey.pem" ]]; then
  sed -i "s/^NGINX_PHASE=.*/NGINX_PHASE='production'/" "$runtime"
  NGINX_PHASE=production
else
  echo '[PASS] No existing certificate found; using HTTP bootstrap Nginx'
fi
docker run --rm --entrypoint /bin/sh \
  -e MINIO_S3_ENDPOINT -e MEDUSA_MINIO_ACCESS_KEY -e MEDUSA_MINIO_SECRET_KEY -e STRAPI_MINIO_ACCESS_KEY -e STRAPI_MINIO_SECRET_KEY -e MINIO_MEDUSA_BUCKET -e MINIO_STRAPI_BUCKET \
  minio/mc:RELEASE.2025-03-12T17-29-24Z -ec 'mc alias set medusa "$MINIO_S3_ENDPOINT" "$MEDUSA_MINIO_ACCESS_KEY" "$MEDUSA_MINIO_SECRET_KEY" >/dev/null; mc alias set strapi "$MINIO_S3_ENDPOINT" "$STRAPI_MINIO_ACCESS_KEY" "$STRAPI_MINIO_SECRET_KEY" >/dev/null; mc ls "medusa/$MINIO_MEDUSA_BUCKET" >/dev/null; mc ls "strapi/$MINIO_STRAPI_BUCKET" >/dev/null; ! mc ls "medusa/$MINIO_STRAPI_BUCKET" >/dev/null 2>&1; ! mc ls "strapi/$MINIO_MEDUSA_BUCKET" >/dev/null 2>&1' || { echo '[BLOCKED] MinIO application bucket access policy validation failed'; exit 1; }
unset MEDUSA_MINIO_ACCESS_KEY MEDUSA_MINIO_SECRET_KEY STRAPI_MINIO_ACCESS_KEY STRAPI_MINIO_SECRET_KEY
echo '[PASS] MinIO application identities have intended bucket-only access'
cd "$repo"
docker compose --env-file "$runtime" -f compose.production.yml build backend backend-migration cms
PETSHOP_RUNTIME_ENV_FILE="$runtime" ./docker/scripts/verify-remote-services.sh
PETSHOP_RUNTIME_ENV_FILE="$runtime" ./docker/scripts/migrate-backend.sh
PETSHOP_RUNTIME_ENV_FILE="$runtime" ./docker/scripts/migrate-cms.sh
key_file="$(mktemp "$root/runtime/.publishable-key.XXXXXX")"
chmod 0666 "$key_file"
docker compose --env-file "$runtime" -f compose.production.yml run --rm --no-deps -T -v "$key_file:/run/deployment-publishable-key" -e DEPLOYMENT_PUBLISHABLE_KEY_FILE=/run/deployment-publishable-key backend-migration pnpm medusa exec /workspace/apps/backend/src/migration-scripts/bootstrap-storefront-publishable-key.ts >/dev/null 2>&1 || { echo '[BLOCKED] Medusa Storefront publishable-key bootstrap failed'; exit 1; }
publishable_key="$(<"$key_file")"
[[ "$publishable_key" =~ ^pk_[A-Za-z0-9]+$ ]] || { echo '[BLOCKED] Medusa Storefront publishable-key bootstrap did not return a valid key'; exit 1; }
printf "NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY='%s'\n" "$publishable_key" >>"$runtime"
rm -f "$key_file"
key_file=""
unset publishable_key
docker compose --env-file "$runtime" -f compose.production.yml build storefront
docker compose --env-file "$runtime" -f compose.production.yml up -d --remove-orphans
PETSHOP_RUNTIME_ENV_FILE="$runtime" PETSHOP_SKIP_PUBLIC_EDGE=true ./docker/scripts/health-check.sh
if [[ "$NGINX_PHASE" == bootstrap ]]; then
  expected_ip="$(getenv APPLICATION_VPS_PUBLIC_IP)"
  for hostname in "$PUBLIC_DOMAIN" "$WWW_DOMAIN" "$PANEL_DOMAIN" "$CMS_DOMAIN"; do
    getent ahostsv4 "$hostname" | awk '{print $1}' | sort -u | grep -Fx "$expected_ip" >/dev/null || { echo "[BLOCKED] DNS $hostname"; echo 'Required for: public HTTP ACME validation' >&2; exit 1; }
  done
  email="$(getenv LETSENCRYPT_EMAIL 2>/dev/null || true)"
  [[ -n "$email" ]] || { echo '[BLOCKED] LETSENCRYPT_EMAIL'; echo 'Required for: first TLS certificate issuance' >&2; exit 1; }
  docker run --rm -v "$ACME_WEBROOT:/var/www/certbot" -v "$SSL_CERTIFICATE_HOST_DIR:/etc/letsencrypt" certbot/certbot:latest certonly --webroot --non-interactive --agree-tos --email "$email" -w /var/www/certbot -d "$PUBLIC_DOMAIN" -d "$WWW_DOMAIN" -d "$PANEL_DOMAIN" -d "$CMS_DOMAIN" >/dev/null 2>&1 || { echo '[BLOCKED] TLS certificate issuance failed'; exit 1; }
  [[ -f "$SSL_CERTIFICATE_HOST_DIR/live/$PUBLIC_DOMAIN/fullchain.pem" && -f "$SSL_CERTIFICATE_HOST_DIR/live/$PUBLIC_DOMAIN/privkey.pem" ]] || { echo '[BLOCKED] TLS certificate files were not created'; exit 1; }
  sed -i "s/^NGINX_PHASE=.*/NGINX_PHASE='production'/" "$runtime"
  NGINX_PHASE=production
  docker compose --env-file "$runtime" -f compose.production.yml up -d --no-deps --force-recreate nginx
fi
PETSHOP_RUNTIME_ENV_FILE="$runtime" ./docker/scripts/health-check.sh
docker ps --format '{{.Names}} {{.Ports}}'
ss -lntp
for service in backend storefront cms; do
  container="$(docker compose --env-file "$runtime" -f compose.production.yml ps -q "$service")"
  [[ -n "$container" ]] || { echo "[BLOCKED] $service container is missing"; exit 1; }
  ! docker inspect --format '{{range $port, $bindings := .HostConfig.PortBindings}}{{range $bindings}}{{$port}}={{.HostIp}}:{{.HostPort}} {{end}}{{end}}' "$container" | grep -Eq '=(0\.0\.0\.0|::|[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+):' || { echo "[BLOCKED] $service has a host port binding"; exit 1; }
done
! docker ps --format '{{.Image}}' | grep -qi redis || { echo '[BLOCKED] Redis container is present'; exit 1; }
echo '[PASS] Application stack converged without Redis and without public application container ports'
