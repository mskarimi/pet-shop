#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
runner="$root/scripts/deploy/run-backend-migration.sh"
remote="$root/scripts/deploy/application/remote/migrate-backend.sh"

require() {
  local pattern=$1 file=$2 description=$3
  grep -Eq "$pattern" "$file" || { echo "[FAIL] $description" >&2; exit 1; }
}

require '\{--local\|--production\}' "$runner" 'runner exposes local and production modes'
require 'cd "\$root/apps/backend"' "$runner" 'local mode uses Backend working directory and local dotenv loading'
require 'NODE_ENV=development corepack pnpm migration' "$runner" 'local mode forces the Backend development environment through the pinned package manager'
require 'StrictHostKeyChecking=yes' "$runner" 'production uses strict SSH host verification'
require 'runtime/\.env\.runtime' "$runner" 'production uses protected Application runtime'
require 'flock -n 9' "$runner" 'production shares the Application deployment lock'
require 'COMPOSE_PARALLEL_LIMIT=1' "$runner" 'production serializes Compose work'
require 'config --images backend-migration' "$runner" 'production resolves the current migration image'
require 'docker image inspect "\$image"' "$runner" 'production blocks when the current migration image is absent'
require 'Backend and backend-migration image tags differ' "$runner" 'production blocks a stale migration image against newer Backend code'
require 'run --rm --no-deps -T --entrypoint node backend-migration' "$runner" 'production validates authenticated private PostgreSQL from the migration image'
require 'PETSHOP_RUNTIME_ENV_FILE="\$runtime" ./scripts/deploy/application/remote/migrate-backend\.sh' "$runner" 'production reuses the canonical migration execution helper'
require 'Backend is unhealthy after migration' "$runner" 'production validates Backend health after migration'
require 'run_phase schema migration:schema' "$remote" 'remote helper runs the fail-closed schema migration phase'
require 'run_phase script migration:scripts' "$remote" 'remote helper runs the fail-closed migration-script phase'
! rg -q 'docker compose .*\b(build|pull|up)\b|backend-migration-build|backend-reconcile|storefront-reconcile|cms-reconcile|nginx-bootstrap-reconcile|bootstrap_publishable_key' "$runner" || {
  echo '[FAIL] standalone runner includes deployment work' >&2
  exit 1
}

echo '[PASS] standalone Backend migration runner contract assertions'
