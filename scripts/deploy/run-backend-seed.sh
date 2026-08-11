#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
render_only=false
category_dry_run=false
case "$#:${1:-}:${2:-}" in
  1:categories:|1:locations:) seed="$1" ;;
  2:--dry-run:categories|2:--dry-run:locations)
    # Legacy operator preview: render the selected target locally only.
    render_only=true
    seed="$2"
    ;;
  2:categories:--dry-run)
    # The reconciler's canonical read-only preview. This is deliberately not
    # available for any other registered seed.
    category_dry_run=true
    seed=categories
    ;;
  *)
    echo "Usage: $0 {categories|locations} | $0 --dry-run {categories|locations} | $0 categories --dry-run" >&2
    exit 2
    ;;
esac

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

if $render_only; then
  printf 'seed=%s\nartifact=%s\nimage=backend-migration (Compose BACKEND_MIGRATION_IMAGE/IMAGE_TAG)\ncommand=pnpm exec medusa exec %s\n' "$seed" "$artifact" "$artifact"
  exit 0
fi

perl -e 'alarm shift; exec @ARGV' 20 ssh -MNf "${ssh_base[@]}" -o ConnectTimeout=15 -o ControlMaster=yes "$user@$host"
cleanup() {
  ssh -i "$pem" -p "$port" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$known" -o ControlPath="$control" -O exit "$user@$host" >/dev/null 2>&1 || true
}
trap cleanup EXIT
ssh "${ssh_base[@]}" "$user@$host" "sudo -n bash -s -- '$artifact' '$category_dry_run'" <<'REMOTE'
set -Eeuo pipefail
artifact=$1
category_dry_run=$2
[[ "$category_dry_run" == true || "$category_dry_run" == false ]] || { echo '[BLOCKED] invalid category dry-run mode' >&2; exit 2; }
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
if [[ "$category_dry_run" == true ]]; then
  "${compose[@]}" run --rm --no-deps -T --entrypoint sh backend-migration -ec "grep -Fq 'CATEGORY_RECONCILIATION_DRY_RUN' '$artifact'" || { echo '[BLOCKED] backend-migration image lacks category reconciliation dry-run support; update through the normal backend image lifecycle' >&2; exit 1; }
  timeout --signal=TERM --kill-after=30s 10m "${compose[@]}" run --rm --no-deps -T -e CATEGORY_RECONCILIATION_DRY_RUN=true backend-migration pnpm exec medusa exec "$artifact"
elif [[ "$artifact" == './src/migration-scripts/product-category-seed.js' ]]; then
  "${compose[@]}" run --rm --no-deps -T -e CATEGORY_RECONCILIATION_DRY_RUN=false backend-migration pnpm exec medusa exec "$artifact"
else
  "${compose[@]}" run --rm --no-deps -T backend-migration pnpm exec medusa exec "$artifact"
fi
REMOTE
