#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
runner="$root/scripts/deploy/run-backend-seed.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"
mkdir -p "$tmp/repository" "$tmp/runtime"
printf 'test-key\n' >"$tmp/test.pem"
printf 'APPLICATION_VPS_PUBLIC_HOST=test-host\nAPPLICATION_VPS_SSH_USER=test-user\nAPPLICATION_VPS_SSH_PORT=2222\n' >"$tmp/application.env"
printf 'runtime\n' >"$tmp/runtime/.env.runtime"

cat >"$tmp/bin/node" <<'EOF'
#!/usr/bin/env bash
case "${3:-}" in
  APPLICATION_VPS_PUBLIC_HOST) printf 'test-host\n' ;;
  APPLICATION_VPS_SSH_USER) printf 'test-user\n' ;;
  APPLICATION_VPS_SSH_PORT) printf '2222\n' ;;
  *) exit 1 ;;
esac
EOF
cat >"$tmp/bin/find" <<EOF
#!/usr/bin/env bash
printf '%s\n' '$tmp/test.pem'
EOF
cat >"$tmp/bin/perl" <<'EOF'
#!/usr/bin/env bash
shift 3
exec "$@"
EOF
cat >"$tmp/bin/ssh" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "ARGS:$*" >>"$RUNNER_ARGS"
remote_command="${!#}"
if [[ "$remote_command" =~ ^sudo\ -n\ bash\ -s\ --\ \'([^\']+)\'\ \'(true|false)\'$ ]]; then
  artifact="${BASH_REMATCH[1]}"
  dry_run="${BASH_REMATCH[2]}"
  script="$(cat)"
  script="${script//\/opt\/pet-shop-application\/repository/$RUNNER_REPOSITORY}"
  script="${script//\/opt\/pet-shop-application\/runtime\/.env.runtime/$RUNNER_RUNTIME}"
  script="${script//\/opt\/pet-shop-application\/deploy.lock/$RUNNER_LOCK}"
  bash -s -- "$artifact" "$dry_run" <<<"$script"
fi
EOF
cat >"$tmp/bin/docker" <<'EOF'
#!/usr/bin/env bash
printf 'DOCKER:%s\n' "$*" >>"$RUNNER_DOCKER_LOG"
if [[ "${RUNNER_STALE_MARKER:-false}" == true && "$*" == *"grep -Fq 'CATEGORY_RECONCILIATION_DRY_RUN'"* ]]; then exit 1; fi
EOF
cat >"$tmp/bin/flock" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
cat >"$tmp/bin/timeout" <<'EOF'
#!/usr/bin/env bash
shift 3
exec "$@"
EOF
chmod +x "$tmp/bin"/*

run_remote() {
  : >"$tmp/runner.log"
  : >"$tmp/runner.args"
  : >"$tmp/docker.log"
  if ! PATH="$tmp/bin:$PATH" APPLICATION_ENV_FILE="$tmp/application.env" RUNNER_LOG="$tmp/runner.log" RUNNER_ARGS="$tmp/runner.args" RUNNER_DOCKER_LOG="$tmp/docker.log" RUNNER_REPOSITORY="$tmp/repository" RUNNER_RUNTIME="$tmp/runtime/.env.runtime" RUNNER_LOCK="$tmp/deploy.lock" "$runner" "$@" >"$tmp/stdout" 2>"$tmp/stderr"; then
    cat "$tmp/stdout" "$tmp/stderr" "$tmp/runner.args" "$tmp/docker.log" >&2
    exit 1
  fi
}
assert_contains() { grep -Fq -- "$1" "$2" || { echo "[FAIL] missing: $1" >&2; exit 1; }; }
assert_not_contains() { ! grep -Fq -- "$1" "$2" || { echo "[FAIL] unexpected: $1" >&2; exit 1; }; }
assert_before() {
  local first=$1 second=$2 file=$3
  local first_line second_line
  first_line="$(grep -Fn -- "$first" "$file" | head -n 1 | cut -d: -f1)"
  second_line="$(grep -Fn -- "$second" "$file" | head -n 1 | cut -d: -f1)"
  [[ -n "$first_line" && -n "$second_line" && "$first_line" -lt "$second_line" ]] || { echo "[FAIL] expected $first before $second" >&2; exit 1; }
}
assert_rejected() {
  : >"$tmp/runner.log"
  : >"$tmp/runner.args"
  if PATH="$tmp/bin:$PATH" APPLICATION_ENV_FILE="$tmp/application.env" RUNNER_LOG="$tmp/runner.log" RUNNER_ARGS="$tmp/runner.args" RUNNER_DOCKER_LOG="$tmp/docker.log" RUNNER_REPOSITORY="$tmp/repository" RUNNER_RUNTIME="$tmp/runtime/.env.runtime" RUNNER_LOCK="$tmp/deploy.lock" "$runner" "$@" >"$tmp/stdout" 2>"$tmp/stderr"; then
    echo "[FAIL] accepted unsupported arguments: $*" >&2
    exit 1
  fi
  assert_contains 'Usage:' "$tmp/stderr"
  [[ ! -s "$tmp/runner.args" ]] || { echo "[FAIL] rejected arguments invoked SSH: $*" >&2; exit 1; }
}

# No flag remains the production apply default for categories.
run_remote categories
assert_contains "product-category-seed.js' 'false'" "$tmp/runner.args"
assert_contains '-e CATEGORY_RECONCILIATION_DRY_RUN=false backend-migration' "$tmp/docker.log"
assert_not_contains '-e CATEGORY_RECONCILIATION_DRY_RUN=true backend-migration' "$tmp/docker.log"
assert_not_contains 'timeout --signal=TERM' "$tmp/docker.log"

# Only categories --dry-run reaches the remote canonical reconciler preview.
run_remote categories --dry-run
assert_contains "product-category-seed.js' 'true'" "$tmp/runner.args"
assert_contains "grep -Fq 'CATEGORY_RECONCILIATION_DRY_RUN'" "$tmp/docker.log"
assert_contains '-e CATEGORY_RECONCILIATION_DRY_RUN=true backend-migration' "$tmp/docker.log"
assert_before "grep -Fq 'CATEGORY_RECONCILIATION_DRY_RUN'" '-e CATEGORY_RECONCILIATION_DRY_RUN=true backend-migration' "$tmp/docker.log"
assert_not_contains 'location/seed.js' "$tmp/runner.args"

# A stale migration image missing the compiled reconciler marker blocks before
# the preview command can run.
: >"$tmp/docker.log"
: >"$tmp/runner.args"
if PATH="$tmp/bin:$PATH" APPLICATION_ENV_FILE="$tmp/application.env" RUNNER_LOG="$tmp/runner.log" RUNNER_ARGS="$tmp/runner.args" RUNNER_DOCKER_LOG="$tmp/docker.log" RUNNER_REPOSITORY="$tmp/repository" RUNNER_RUNTIME="$tmp/runtime/.env.runtime" RUNNER_LOCK="$tmp/deploy.lock" RUNNER_STALE_MARKER=true "$runner" categories --dry-run >"$tmp/stdout" 2>"$tmp/stderr"; then
  echo '[FAIL] stale category image was accepted for preview' >&2
  exit 1
fi
assert_contains 'lacks category reconciliation dry-run support' "$tmp/stderr"
assert_not_contains '-e CATEGORY_RECONCILIATION_DRY_RUN=true backend-migration' "$tmp/docker.log"
assert_contains '-O exit test-user@test-host' "$tmp/runner.args"

# The older leading flag still renders locally and makes no connection.
: >"$tmp/runner.log"
: >"$tmp/runner.args"
PATH="$tmp/bin:$PATH" APPLICATION_ENV_FILE="$tmp/application.env" RUNNER_LOG="$tmp/runner.log" RUNNER_ARGS="$tmp/runner.args" RUNNER_DOCKER_LOG="$tmp/docker.log" RUNNER_REPOSITORY="$tmp/repository" RUNNER_RUNTIME="$tmp/runtime/.env.runtime" RUNNER_LOCK="$tmp/deploy.lock" "$runner" --dry-run categories >"$tmp/stdout" 2>"$tmp/stderr"
assert_contains 'seed=categories' "$tmp/stdout"
assert_contains 'command=pnpm exec medusa exec ./src/migration-scripts/product-category-seed.js' "$tmp/stdout"
[[ ! -s "$tmp/runner.args" ]] || { echo '[FAIL] legacy rendering invoked SSH' >&2; exit 1; }

# Locations remain a normal registered apply seed; it cannot receive the
# category-only remote preview environment.
run_remote locations
assert_contains "location/seed.js' 'false'" "$tmp/runner.args"
assert_not_contains "location/seed.js' 'true'" "$tmp/runner.args"
assert_not_contains 'CATEGORY_RECONCILIATION_DRY_RUN=' "$tmp/docker.log"
: >"$tmp/runner.args"
PATH="$tmp/bin:$PATH" APPLICATION_ENV_FILE="$tmp/application.env" RUNNER_LOG="$tmp/runner.log" RUNNER_ARGS="$tmp/runner.args" RUNNER_DOCKER_LOG="$tmp/docker.log" RUNNER_REPOSITORY="$tmp/repository" RUNNER_RUNTIME="$tmp/runtime/.env.runtime" RUNNER_LOCK="$tmp/deploy.lock" "$runner" --dry-run locations >"$tmp/stdout" 2>"$tmp/stderr"
assert_contains 'seed=locations' "$tmp/stdout"
[[ ! -s "$tmp/runner.args" ]] || { echo '[FAIL] legacy location rendering invoked SSH' >&2; exit 1; }
assert_rejected locations --dry-run
assert_rejected --unknown
assert_rejected categories --unknown
assert_rejected categories --dry-run --dry-run
assert_rejected --dry-run --dry-run
assert_rejected --dry-run
assert_rejected categories --dry-run locations
assert_rejected locations categories
assert_rejected

echo '[PASS] backend seed runner contract assertions'
