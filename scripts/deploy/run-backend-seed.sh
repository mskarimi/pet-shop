#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
dry_run=false
if [[ "${1:-}" == "--dry-run" ]]; then dry_run=true; shift; fi
seed="${1:-}"
[[ $# -eq 1 && -n "$seed" ]] || { echo "Usage: $0 [--dry-run] {categories|locations}" >&2; exit 2; }

case "$seed" in
  categories) artifact='./src/migration-scripts/product-category-seed.js' ;;
  locations) artifact='./src/modules/location/seed.js' ;;
  *) echo "[BLOCKED] unknown production backend seed: $seed (allowed: categories, locations)" >&2; exit 2 ;;
esac

primary="${APPLICATION_ENV_FILE:-$root/.env.production}"
[[ -r "$primary" ]] || { echo "[BLOCKED] .env.production is required for Application VPS access" >&2; exit 1; }
getenv() { node "$root/scripts/deploy/infrastructure/runtime-env.mjs" --get "$1" "$primary"; }
host="$(getenv APPLICATION_VPS_PUBLIC_HOST)"; user="$(getenv APPLICATION_VPS_SSH_USER)"; port="$(getenv APPLICATION_VPS_SSH_PORT)"
known="$(getenv VERIFIED_KNOWN_HOSTS_FILE 2>/dev/null || true)"; [[ -r "$known" ]] || known="$HOME/.ssh/known_hosts"
pem="$(find "$root" -maxdepth 1 -type f -name '*.pem' -print -quit)"; [[ -r "$pem" ]] || { echo '[BLOCKED] root PEM file' >&2; exit 1; }
control="/tmp/pet-shop-production-seed-$$.sock"
ssh_base=(-i "$pem" -p "$port" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$known" -o ControlMaster=auto -o ControlPersist=120 -o ControlPath="$control")

if $dry_run; then
  printf 'seed=%s\nartifact=%s\nimage=backend-migration (Compose BACKEND_MIGRATION_IMAGE/IMAGE_TAG)\ncommand=pnpm exec medusa exec %s\n' "$seed" "$artifact" "$artifact"
  exit 0
fi

perl -e 'alarm shift; exec @ARGV' 20 ssh -MNf "${ssh_base[@]}" -o ConnectTimeout=15 -o ControlMaster=yes "$user@$host"
ssh "${ssh_base[@]}" "$user@$host" "sudo -n bash -s -- '$artifact'" <<'REMOTE'
set -Eeuo pipefail
artifact=$1
repo=/opt/pet-shop-application/repository
runtime=/opt/pet-shop-application/runtime/.env.runtime
[[ -r "$runtime" ]] || { echo '[BLOCKED] protected Application runtime is unavailable' >&2; exit 1; }
command -v flock >/dev/null || { echo '[BLOCKED] flock is unavailable' >&2; exit 1; }
exec 9>/opt/pet-shop-application/deploy.lock
flock -n 9 || { echo '[BLOCKED] another Application deployment, migration, bootstrap, or seed is active' >&2; exit 1; }
cd "$repo"
export COMPOSE_PARALLEL_LIMIT=1
compose=(docker compose --env-file "$runtime" -f compose.production.yml)
"${compose[@]}" config -q
"${compose[@]}" run --rm --no-deps -T --entrypoint sh backend-migration -ec "test -f '$artifact'"
"${compose[@]}" run --rm --no-deps -T backend-migration pnpm exec medusa exec "$artifact"
REMOTE
ssh -i "$pem" -p "$port" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$known" -o ControlPath="$control" -O exit "$user@$host" >/dev/null 2>&1 || true
