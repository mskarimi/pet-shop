#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"
[[ "${CONFIRM_PRODUCTION_SEED:-}" == "yes" ]] || { echo "Refusing to seed. Review the target database, then run CONFIRM_PRODUCTION_SEED=yes $0" >&2; exit 2; }
"$(dirname "$0")/verify-remote-services.sh"
compose run --rm --no-deps backend pnpm seed
