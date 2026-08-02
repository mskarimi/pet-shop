#!/usr/bin/env bash
set -Eeuo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"$script_dir/check-docker.sh"
"$script_dir/validate-env.sh" "${INFRASTRUCTURE_ENV_FILE:-/opt/pet-shop-application/.env.infrastructure}" "${PRODUCTION_ENV_FILE:-/opt/pet-shop-application/.env.production}"
"$script_dir/check-dns.sh"
"$script_dir/check-infrastructure.sh"
echo "preflight completed without starting application services"
