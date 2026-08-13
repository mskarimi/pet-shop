#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/../remote/common.sh"
source "$(dirname "$0")/../remote/release-state.sh"

command -v flock >/dev/null || { echo '[BLOCKED] flock release-state lock' >&2; exit 1; }
exec 9>"${PETSHOP_DEPLOY_LOCK_FILE:-$(dirname "$ROOT_DIR")/deploy.lock}"
flock -n 9 || { echo '[BLOCKED] active Application deployment lock' >&2; exit 1; }
! ps -eo args= | grep -E '[d]ocker compose .*compose\.production\.yml (build|run|up)|[m]igrate-(backend|cms)\.sh' >/dev/null || { echo '[BLOCKED] active Application deployment work' >&2; exit 1; }
require_environment
release_state_reconcile
