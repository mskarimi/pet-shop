#!/usr/bin/env bash
set -Eeuo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$script_dir/../.." && pwd)"
runtime="${RUNTIME_ENV_FILE:-/opt/pet-shop-application/.env.runtime}"
phase="${1:?usage: validate-nginx.sh bootstrap|production}"
[[ "$phase" =~ ^(bootstrap|production)$ ]] || exit 2
NGINX_PHASE="$phase" docker compose --env-file "$runtime" -f "$root/compose.production.yml" run --rm --no-deps nginx nginx -t
