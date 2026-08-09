#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"

compose rm -f -s
if [[ "${1:-}" == "--aggressive" ]]; then
  echo '[BLOCKED] --aggressive image pruning is not provenance-safe' >&2
  echo 'Required for: retain active/rollback backend-migration images and live application images' >&2
  exit 2
fi
