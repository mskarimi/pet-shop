#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/compose.production.yml"
ENV_FILE="${PETSHOP_RUNTIME_ENV_FILE:-$ROOT_DIR/.env.production}"

require_environment() {
  [[ -f "$ENV_FILE" ]] || { echo "Missing $ENV_FILE; copy .env.production.example and set real values." >&2; exit 1; }
}

compose() {
  require_environment
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

service_name_is_valid() {
  [[ "$1" =~ ^(backend|storefront|cms|nginx)$ ]]
}
