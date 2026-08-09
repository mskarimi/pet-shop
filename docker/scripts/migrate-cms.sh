#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"
compose run --rm --no-deps cms pnpm migrate
