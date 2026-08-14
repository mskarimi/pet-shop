#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
helper="$root/scripts/deploy/application/remote/migrate-backend.sh"
remote="$root/scripts/deploy/application/remote-deploy.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/bin"
touch "$tmp/runtime"

cat >"$tmp/bin/timeout" <<'EOF'
#!/usr/bin/env bash
set -Eeuo pipefail
for argument in "$@"; do
  case "$argument" in
    --signal=*|--kill-after=*|*[0-9]s) shift ;;
    *) break ;;
  esac
done
if [[ "${MIGRATION_TEST_TIMEOUT_PHASE:-}" == "${*: -1}" ]]; then
  exit 124
fi
exec "$@"
EOF

cat >"$tmp/bin/docker" <<'EOF'
#!/usr/bin/env bash
set -Eeuo pipefail
printf '%s\n' "$*" >>"$MIGRATION_TEST_DOCKER_LOG"
case "$*" in
  *'pnpm migration:schema'*) exit "${MIGRATION_TEST_SCHEMA_EXIT:-0}" ;;
  *'pnpm migration:scripts'*) exit "${MIGRATION_TEST_SCRIPT_EXIT:-0}" ;;
  *) echo "unexpected docker invocation: $*" >&2; exit 97 ;;
esac
EOF
chmod +x "$tmp/bin/timeout" "$tmp/bin/docker"

run_case() {
  local name=$1 schema_exit=$2 script_exit=$3 timeout_phase=$4 expected_exit=$5
  local output="$tmp/$name.output" log="$tmp/$name.docker"
  : >"$log"
  set +e
  PATH="$tmp/bin:$PATH" \
    PETSHOP_RUNTIME_ENV_FILE="$tmp/runtime" \
    MIGRATION_TEST_DOCKER_LOG="$log" \
    MIGRATION_TEST_SCHEMA_EXIT="$schema_exit" \
    MIGRATION_TEST_SCRIPT_EXIT="$script_exit" \
    MIGRATION_TEST_TIMEOUT_PHASE="$timeout_phase" \
    "$helper" >"$output" 2>&1
  local actual=$?
  set -e
  [[ "$actual" -eq "$expected_exit" ]] || { echo "[FAIL] $name: exit $actual, expected $expected_exit" >&2; cat "$output" >&2; exit 1; }
  printf '%s\n' "$output"
}

success_output="$(run_case success 0 0 '' 0)"
grep -Fq 'backend-schema-migration-exit=0' "$success_output"
grep -Fq 'backend-script-migration-exit=0' "$success_output"
grep -Fq 'backend-migration-exit=0' "$success_output"
grep -Fq 'pnpm migration:schema' "$tmp/success.docker"
grep -Fq 'pnpm migration:scripts' "$tmp/success.docker"

schema_failure_output="$(run_case schema-failure 1 0 '' 1)"
grep -Fq 'backend-schema-migration-exit=1' "$schema_failure_output"
! grep -Fq 'pnpm migration:scripts' "$tmp/schema-failure.docker"
! grep -Fq 'backend-migration-exit=0' "$schema_failure_output"

script_failure_output="$(run_case script-failure 0 1 '' 1)"
grep -Fq 'backend-schema-migration-exit=0' "$script_failure_output"
grep -Fq 'backend-script-migration-exit=1' "$script_failure_output"
! grep -Fq 'backend-migration-exit=0' "$script_failure_output"

schema_timeout_output="$(run_case schema-timeout 0 0 migration:schema 124)"
grep -Fq 'backend-schema-migration-exit=124' "$schema_timeout_output"
! grep -Fq 'pnpm migration:scripts' "$tmp/schema-timeout.docker"
! grep -Fq 'backend-migration-exit=0' "$schema_timeout_output"

script_timeout_output="$(run_case script-timeout 0 0 migration:scripts 124)"
grep -Fq 'backend-schema-migration-exit=0' "$script_timeout_output"
grep -Fq 'backend-script-migration-exit=124' "$script_timeout_output"
! grep -Fq 'backend-migration-exit=0' "$script_timeout_output"

migration_line="$(grep -n 'run_logged backend-migration env PETSHOP_RUNTIME_ENV_FILE="\$runtime" ./scripts/deploy/application/remote/migrate-backend.sh' "$remote" | cut -d: -f1)"
build_line="$(grep -n 'compose_logged backend-build build backend' "$remote" | cut -d: -f1)"
[[ -n "$migration_line" && -n "$build_line" && "$migration_line" -lt "$build_line" ]] || { echo '[FAIL] Backend build is not ordered after the canonical migration gate' >&2; exit 1; }
grep -Fq 'set -Eeuo pipefail' "$remote" || { echo '[FAIL] remote deployer can swallow migration helper failures' >&2; exit 1; }
run_logged_body="$(sed -n '/^run_logged() {/,/^}/p' "$remote")"
grep -Fq 'if ! "$@" >"$log" 2>&1; then' <<<"$run_logged_body" || { echo '[FAIL] canonical migration command failure is not captured by run_logged' >&2; exit 1; }
grep -Fq 'return 1' <<<"$run_logged_body" || { echo '[FAIL] run_logged does not return non-zero after a migration failure' >&2; exit 1; }
deployment_window="$(sed -n "${migration_line},${build_line}p" "$remote")"
! grep -Eq 'backend-migration.*(\|\| true|\|\| :)' <<<"$deployment_window" || { echo '[FAIL] canonical migration failure is explicitly ignored before Backend build' >&2; exit 1; }
! grep -Eq 'if .*run_logged backend-migration|run_logged backend-migration.*;' <<<"$deployment_window" || { echo '[FAIL] canonical migration gate is conditionally bypassable before Backend build' >&2; exit 1; }

echo '[PASS] Backend migration phases fail closed and precede Backend build/activation'
