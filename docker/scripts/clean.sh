#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"

compose rm -f -s
if [[ "${1:-}" == "--aggressive" ]]; then
  docker image prune -f --filter label=com.petshop.managed=true
fi
