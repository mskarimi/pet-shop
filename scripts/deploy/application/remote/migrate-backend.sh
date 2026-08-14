#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/compose.production.yml"
RUNTIME_ENV_FILE="${PETSHOP_RUNTIME_ENV_FILE:-/opt/pet-shop-application/.env.runtime}"
: "${MIGRATION_TIMEOUT_SECONDS:=1800}"

[[ -f "$RUNTIME_ENV_FILE" ]] || {
  echo "Protected runtime environment file is missing." >&2
  exit 1
}

# Compose normally keeps stdin open for `run`; migrations are an unattended
# operational command, so explicitly close stdin and disable TTY allocation.
# The container is intentionally retained for inspection. A timeout makes a
# stalled migration an operator-visible failure and never retries it.
run_phase() {
  local phase=$1 command=$2 exit_code
  printf 'backend-%s-migration-started-at=%s\n' "$phase" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  set +e
  timeout --signal=TERM --kill-after=30s "${MIGRATION_TIMEOUT_SECONDS}s" \
    docker compose --env-file "$RUNTIME_ENV_FILE" -f "$COMPOSE_FILE" \
    run --no-deps -T backend-migration pnpm "$command" < /dev/null
  exit_code=$?
  set -e
  printf 'backend-%s-migration-finished-at=%s\n' "$phase" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  printf 'backend-%s-migration-exit=%s\n' "$phase" "$exit_code"
  return "$exit_code"
}

run_phase schema migration:schema || exit $?
run_phase script migration:scripts || exit $?
printf 'backend-migration-finished-at=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
printf 'backend-migration-exit=0\n'
