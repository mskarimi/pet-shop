#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
mode="${1:-}"
preflight_only=false

usage() {
  echo "Usage: $0 {--local|--production} [--preflight-only]" >&2
  exit 2
}

[[ "$mode" == --local || "$mode" == --production ]] || usage
if [[ "${2:-}" == --preflight-only ]]; then
  preflight_only=true
  shift
fi
[[ $# -eq 1 ]] || usage

if [[ "$mode" == --local ]]; then
  [[ "$preflight_only" == false ]] || { echo '[PASS] local migration preflight: canonical command is pnpm migration'; exit 0; }
  echo '[INFO] running local Backend Medusa migrations'
  cd "$root/apps/backend"
  exec env -u DATABASE_URL -u REDIS_URL NODE_ENV=development corepack pnpm migration
fi

primary="${APPLICATION_ENV_FILE:-$root/.env.production}"
[[ -r "$primary" ]] || { echo '[BLOCKED] .env.production is required for Application VPS access' >&2; exit 1; }
getenv() { node "$root/scripts/deploy/infrastructure/runtime-env.mjs" --get "$1" "$primary"; }

host="$(getenv APPLICATION_VPS_PUBLIC_HOST)"
user="$(getenv APPLICATION_VPS_SSH_USER)"
port="$(getenv APPLICATION_VPS_SSH_PORT)"
known="$(getenv VERIFIED_KNOWN_HOSTS_FILE 2>/dev/null || true)"
[[ -r "$known" ]] || known="$HOME/.ssh/known_hosts"
pems=()
while IFS= read -r pem; do pems+=("$pem"); done < <(find "$root" -maxdepth 1 -type f -name '*.pem' -print)
[[ ${#pems[@]} -eq 1 && -r "${pems[0]:-}" ]] || { echo '[BLOCKED] root PEM file' >&2; exit 1; }
chmod 600 "${pems[0]}"
(ssh-keygen -F "$host" -f "$known" >/dev/null 2>&1 || ssh-keygen -F "[$host]:$port" -f "$known" >/dev/null 2>&1) || {
  echo '[BLOCKED] verified SSH host key' >&2
  exit 1
}

control="/tmp/pet-shop-production-migration-$$.sock"
cleanup() {
  ssh -i "${pems[0]}" -p "$port" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$known" -o ControlPath="$control" -O exit "$user@$host" >/dev/null 2>&1 || true
  rm -f "$control"
}
trap cleanup EXIT
ssh_options=(-i "${pems[0]}" -p "$port" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$known" -o ControlMaster=auto -o ControlPersist=120 -o ControlPath="$control")

perl -e 'alarm shift; exec @ARGV' 20 ssh -MNf "${ssh_options[@]}" -o ConnectTimeout=15 -o ControlMaster=yes "$user@$host" || {
  echo '[BLOCKED] strict SSH ControlMaster connection' >&2
  exit 1
}

remote_action=run
[[ "$preflight_only" == true ]] && remote_action=preflight
ssh "${ssh_options[@]}" "$user@$host" "sudo -n bash -s -- '$remote_action'" <<'REMOTE'
set -Eeuo pipefail

action=$1
root=/opt/pet-shop-application
repo="$root/repository"
runtime="$root/runtime/.env.runtime"
[[ "$action" == preflight || "$action" == run ]] || { echo '[BLOCKED] migration action' >&2; exit 2; }
[[ -r "$runtime" ]] || { echo '[BLOCKED] protected Application runtime is unavailable' >&2; exit 1; }
[[ -d "$repo/.git" ]] || { echo '[BLOCKED] Application repository is unavailable' >&2; exit 1; }
command -v flock >/dev/null || { echo '[BLOCKED] flock is unavailable' >&2; exit 1; }

exec 9>"$root/deploy.lock"
flock -n 9 || { echo '[BLOCKED] another Application deployment, migration, bootstrap, or seed is active' >&2; exit 1; }
ps -eo args= | grep -E '[d]ocker compose .*compose\.production\.yml (build|run|up)|[m]igrate-(backend|cms)\.sh' >/dev/null && {
  echo '[BLOCKED] prior Application deployment work is still active' >&2
  exit 1
}

cd "$repo"
export COMPOSE_PARALLEL_LIMIT=1
compose=(docker compose --env-file "$runtime" -f compose.production.yml)
"${compose[@]}" config -q
image="$("${compose[@]}" config --images backend-migration)"
[[ -n "$image" ]] || { echo '[BLOCKED] backend migration image cannot be resolved' >&2; exit 1; }
docker image inspect "$image" >/dev/null || { echo '[BLOCKED] current backend migration image is unavailable; deploy the matching Backend release first' >&2; exit 1; }
backend_image="$("${compose[@]}" config --images backend)"
[[ -n "$backend_image" ]] || { echo '[BLOCKED] Backend image cannot be resolved' >&2; exit 1; }
[[ "${backend_image##*:}" == "${image##*:}" ]] || {
  echo '[BLOCKED] Backend and backend-migration image tags differ; deploy the matching Backend release first' >&2
  exit 1
}

backend_container="$("${compose[@]}" ps -q backend)"
[[ -n "$backend_container" ]] || { echo '[BLOCKED] Backend container is not running' >&2; exit 1; }
[[ "$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$backend_container")" == healthy ]] || {
  echo '[BLOCKED] Backend container is not healthy' >&2
  exit 1
}
"${compose[@]}" run --rm --no-deps -T --entrypoint node backend-migration -e '
  const { Client } = require("pg")
  const url = new URL(process.env.DATABASE_URL || "")
  if (!url.hostname || (url.port && url.port !== "5432")) process.exit(1)
  const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000 })
  client.connect().then(() => client.query("select 1")).then(() => client.end()).then(() => process.exit(0)).catch(() => process.exit(1))
' >/dev/null || { echo '[BLOCKED] authenticated private PostgreSQL validation failed' >&2; exit 1; }
echo '[PASS] production migration preflight: runtime, lock, matching Backend/migration images, Backend health, and private PostgreSQL are ready'
[[ "$action" == preflight ]] && exit 0

echo '[INFO] running one protected Backend migration; failures are not retried'
env PETSHOP_RUNTIME_ENV_FILE="$runtime" ./scripts/deploy/application/remote/migrate-backend.sh
[[ "$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$backend_container")" == healthy ]] || {
  echo '[BLOCKED] Backend is unhealthy after migration' >&2
  exit 1
}
echo '[PASS] Backend migration completed and Backend remains healthy; no service was reconciled'
REMOTE
