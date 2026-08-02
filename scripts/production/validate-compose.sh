#!/usr/bin/env bash
set -Eeuo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$script_dir/../.." && pwd)"
runtime="${RUNTIME_ENV_FILE:-/opt/pet-shop-application/.env.runtime}"
test -f "$runtime"
docker compose --env-file "$runtime" -f "$root/compose.production.yml" config --quiet
