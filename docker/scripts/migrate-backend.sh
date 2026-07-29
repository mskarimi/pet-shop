#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"
"$(dirname "$0")/verify-remote-services.sh"
compose run --rm --no-deps backend pnpm migration
