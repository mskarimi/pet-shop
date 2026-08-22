#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
wrapper="$root/scripts/deploy/application.sh"
remote="$root/scripts/deploy/application/remote-deploy.sh"
preflight="$root/scripts/deploy/application/remote-preflight.sh"
cleanup="$root/scripts/deploy/application/maintenance/cleanup.sh"
runtime_env="$root/scripts/deploy/application/runtime-env.mjs"
compose="$root/compose.production.yml"

require() {
  local pattern=$1 file=$2 description=$3
  grep -Eq "$pattern" "$file" || { echo "[FAIL] $description" >&2; exit 1; }
}
require_before() {
  local first=$1 second=$2 file=$3 description=$4 first_line second_line
  first_line="$(grep -n -m1 -E "$first" "$file" | cut -d: -f1)"
  second_line="$(grep -n -m1 -E "$second" "$file" | cut -d: -f1)"
  [[ -n "$first_line" && -n "$second_line" && "$first_line" -lt "$second_line" ]] || { echo "[FAIL] $description" >&2; exit 1; }
}
require_line_before() {
  local first=$1 second_line=$2 description=$3 first_line
  first_line="$(grep -n -m1 -E "$first" "$remote" | cut -d: -f1)"
  [[ -n "$first_line" && -n "$second_line" && "$first_line" -lt "$second_line" ]] || { echo "[FAIL] $description" >&2; exit 1; }
}
preflight_exit_line="$(grep -n -m1 '^exit 0$' "$preflight" | cut -d: -f1)"
[[ -n "$preflight_exit_line" ]] || { echo '[FAIL] canonical preflight-only guard does not exit successfully' >&2; exit 1; }

require 'backend\|cms\|storefront' "$wrapper" 'wrapper accepts Backend, CMS, and Storefront preflight-only modes'
require 'backend\|cms\|storefront' "$remote" 'remote deployer accepts Backend, CMS, and Storefront preflight-only modes'
require 'backend\|cms\|storefront' "$preflight" 'read-only remote preflight accepts Backend, CMS, and Storefront targets'
[[ -x "$preflight" ]] || { echo '[FAIL] read-only remote preflight runner must be executable' >&2; exit 1; }
require 'Backend, CMS, or Storefront canonical preflight' "$wrapper" 'wrapper rejects Full preflight-only mode with allowed targets'
require 'Backend, CMS, or Storefront canonical preflight' "$remote" 'remote deployer rejects Full preflight-only mode with allowed targets'
require 'remote-deploy\.sh.*\$component.*\$mode' "$wrapper" 'wrapper forwards the canonical mode to remote deployer'
require 'remote-preflight\.sh.*\$component' "$wrapper" 'wrapper invokes the read-only remote preflight directly'
require_before 'if \[\[ "\$mode" == --preflight-only \]\]; then' 'bundle="\$\(mktemp -d\)"' "$wrapper" 'wrapper avoids deployment bundle staging for preflight-only'
require 'exec "\$repo/scripts/deploy/application/remote-preflight\.sh" "\$component"' "$remote" 'staged remote deployer delegates preflight-only to the read-only runner'
require 'migrate-backend\.sh,migrate-cms\.sh' "$wrapper" 'wrapper packages both directly invoked migration helpers'
require 'flock -n 9' "$remote" 'canonical lock is retained'
require 'assert_no_local_infrastructure PostgreSQL' "$remote" 'topology preflight is retained'
require 'Infrastructure PostgreSQL, MinIO, and Redis private TCP connectivity' "$remote" 'private endpoint preflight is retained'
require 'minio_preflight_container="pet-shop-minio-preflight-\$\$"' "$remote" 'named bounded MinIO utility container is retained for normal deployment'
require 'com.petshop.lifecycle=minio-preflight' "$remote" 'utility container is provenance-labeled'
require 'docker run "\$\{minio_preflight_pull_options\[@\]\}" --rm --name "\$minio_preflight_container"' "$remote" 'utility uses task-owned automatic removal with scoped pull behavior'
require 'docker container ls -a --filter "name=\^/' "$remote" 'cleanup uses an anchored exact-name lookup'
require 'docker rm "\$minio_preflight_container_id"' "$remote" 'exceptional cleanup removes only the exact task-owned container ID'
require 'post-cleanup exact utility container absence' "$remote" 'cleanup verifies final exact-container absence'
require 'duplicate cleanup attempt' "$remote" 'cleanup rejects duplicate lifecycle ownership'
! rg -q 'No such (object|container)' "$remote" || { echo '[FAIL] cleanup uses human-readable absence matching' >&2; exit 1; }
require 'timeout --signal=TERM --kill-after=5s 30s docker run "\$\{minio_preflight_pull_options\[@\]\}"' "$remote" 'MinIO utility timeout is bounded'
require 'require_preflight_diagnostic_image' "$preflight" 'preflight checks diagnostic images before use'
require 'docker image inspect "\$minio_preflight_image"' "$preflight" 'preflight checks local diagnostic image availability without pulling'
require 'infra\.version == 4' "$preflight" 'preflight enforces RFC1918 Infrastructure routing from protected runtime'
require 'MEDUSA_DATABASE_URL' "$preflight" 'preflight validates Medusa PostgreSQL routing'
require 'STRAPI_DATABASE_URL' "$preflight" 'preflight validates Strapi PostgreSQL routing'
require 'database\.hostname != redis\.hostname.*database\.port != 5432' "$preflight" 'preflight blocks non-private PostgreSQL routing'
require 'configured Application private IP is not assigned' "$preflight" 'preflight proves the configured Application private IP is assigned'
require 'docker inspect --format' "$preflight" 'preflight inspects Application Docker port bindings'
require 'ss -lntp' "$preflight" 'preflight inspects listener ownership and public bindings'
require 'urllib\.request\.ProxyHandler\(\{\}\)' "$preflight" 'MinIO diagnostics disable inherited proxy routing'
require 'preflight diagnostic image is not present locally' "$preflight" 'missing diagnostic image fails closed with a target-specific message'
require 'minio_preflight_pull_options\+=\(--pull=never\)' "$remote" 'preflight-only MinIO run disables pulling'
! rg -q 'git -C .* (fetch|checkout|reset)( |$)|git clone|install -d|sed -i|mktemp|docker run|docker compose run|compose run|docker rm|docker image (build|pull|prune|rm)' "$preflight" || { echo '[FAIL] read-only preflight contains a deployment mutation' >&2; exit 1; }
require_before 'resource preflight permits sequential source builds' 'backend\) backend_preflight_container=' "$preflight" 'resource admission occurs before Backend container admission'
require_before 'resource preflight permits sequential source builds' 'cms\) cms_preflight_container=' "$preflight" 'resource admission occurs before CMS container admission'
require_before 'backend\) backend_preflight_container=' 'require_preflight_diagnostic_image$' "$preflight" 'Backend container admission occurs before MinIO image admission'
require_before 'cms\) cms_preflight_container=' 'require_preflight_diagnostic_image$' "$preflight" 'CMS container admission occurs before MinIO image admission'
require_before 'require_preflight_diagnostic_image$' 'preflight_minio\(\) \{' "$preflight" 'MinIO image presence check occurs before read-only MinIO verification'
require 'Medusa MinIO authentication failure' "$remote" 'Medusa authentication diagnostic exists'
require 'Strapi MinIO authentication failure' "$remote" 'Strapi authentication diagnostic exists'
require 'own-bucket access failure' "$remote" 'own-bucket diagnostic exists'
require 'unexpected cross-bucket access' "$remote" 'cross-bucket diagnostic exists'
require 'cross-bucket denial was not an AccessDenied policy result' "$remote" 'non-policy cross-bucket failure diagnostic exists'
require 'exact-container lookup failed|post-cleanup exact-container absence check failed|exact cleanup command failed' "$remote" 'cleanup diagnostic exists'
require 'utility wrapper/exit-code failure' "$remote" 'wrapper exit diagnostic exists'
require 'canonical read-only preflight completed' "$preflight" 'preflight-only terminates without deployment mutation'
require 'resource preflight permits sequential source builds' "$preflight" 'preflight-only retains the disk gate'
require 'Application preflight target: \$component' "$preflight" 'preflight reports selected target'
require 'Application preflight available memory' "$preflight" 'preflight reports available memory'
require 'Application preflight available disk' "$preflight" 'preflight reports available disk'
require 'Application preflight current Docker memory usage' "$preflight" 'preflight reports Docker memory usage'
require 'timeout.*docker stats --no-stream' "$preflight" 'preflight bounds Docker memory reporting'
! rg -q 'docker stats.*\|\| true' "$preflight" || { echo '[FAIL] preflight ignores Docker memory-reporting failure' >&2; exit 1; }
require 'backend_preflight_container' "$preflight" 'Backend preflight retains its admitted container identity'
require 'docker exec -e REDIS_URL "\$backend_preflight_container"' "$preflight" 'Backend preflight validates protected Redis input through docker exec'
require 'docker exec -e STRAPI_DATABASE_URL "\$cms_preflight_container"' "$preflight" 'CMS preflight validates protected PostgreSQL input through docker exec'
require 'label=com\.docker\.compose\.project=pet-shop' "$preflight" 'target diagnostics are limited to the Application Compose project'
[[ "$preflight_exit_line" -gt "$(grep -n -m1 '^case "\$component" in$' "$preflight" | tail -1 | cut -d: -f1)" ]] || { echo '[FAIL] canonical preflight exit precedes target diagnostics' >&2; exit 1; }
require 'compose_logged storefront-build build storefront' "$remote" 'Storefront build remains canonical'
[[ -x "$root/scripts/deploy/application/remote/health-check.sh" ]] || { echo '[FAIL] health-check helper must be executable for direct canonical invocation' >&2; exit 1; }
require 'run_logged backend-migration env PETSHOP_RUNTIME_ENV_FILE="\$runtime" \./scripts/deploy/application/remote/migrate-backend\.sh' "$remote" 'Backend migration helper is directly invoked by the canonical deployment'
require 'run_logged cms-migration env PETSHOP_RUNTIME_ENV_FILE="\$runtime" \./scripts/deploy/application/remote/migrate-cms\.sh' "$remote" 'CMS migration helper is directly invoked by the canonical deployment'

wrapper_test_dir="$(mktemp -d)"
trap 'rm -rf "$wrapper_test_dir"' EXIT
install -d "$wrapper_test_dir/bin" "$wrapper_test_dir/scripts/deploy"
cp "$wrapper" "$wrapper_test_dir/scripts/deploy/application.sh"
touch "$wrapper_test_dir/.env.production" "$wrapper_test_dir/test.pem" "$wrapper_test_dir/known_hosts"
cat >"$wrapper_test_dir/bin/node" <<'EOF'
#!/usr/bin/env bash
case "$*" in
  *APPLICATION_VPS_PUBLIC_HOST*) echo test-host ;;
  *APPLICATION_VPS_SSH_USER*) echo test-user ;;
  *APPLICATION_VPS_SSH_PORT*) echo 22 ;;
  *VERIFIED_KNOWN_HOSTS_FILE*) echo "${WRAPPER_TEST_DIR}/known_hosts" ;;
esac
EOF
cat >"$wrapper_test_dir/bin/ssh-keygen" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
cat >"$wrapper_test_dir/bin/perl" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
cat >"$wrapper_test_dir/bin/ssh" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"${WRAPPER_TEST_DIR}/ssh.log"
exit 0
EOF
cat >"$wrapper_test_dir/bin/find" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "${WRAPPER_TEST_DIR}/test.pem"
EOF
cat >"$wrapper_test_dir/bin/mktemp" <<'EOF'
#!/usr/bin/env bash
echo '[FAIL] wrapper entered normal bundle staging' >&2
exit 99
EOF
chmod 0755 "$wrapper_test_dir/bin/"*
PATH="$wrapper_test_dir/bin:$PATH" WRAPPER_TEST_DIR="$wrapper_test_dir" APPLICATION_ENV_FILE="$wrapper_test_dir/.env.production" bash "$wrapper_test_dir/scripts/deploy/application.sh" backend --preflight-only
rg -q 'remote-preflight\.sh '\''backend'\''' "$wrapper_test_dir/ssh.log" || { echo '[FAIL] wrapper preflight did not invoke the dedicated remote runner' >&2; exit 1; }
! rg -q 'staging|tar -xzf|remote-deploy\.sh' "$wrapper_test_dir/ssh.log" || { echo '[FAIL] wrapper preflight reached normal remote staging' >&2; exit 1; }

require_index_executable() {
  local path=$1 mode
  mode="$(git -C "$root" ls-files --stage -- "$path" | awk 'NR == 1 { print $1 }')"
  [[ "$mode" == 100755 ]] || { echo "[FAIL] $path must be tracked executable for direct canonical invocation (got ${mode:-missing})" >&2; exit 1; }
  [[ -x "$root/$path" ]] || { echo "[FAIL] $path must be executable in the source worktree" >&2; exit 1; }
}

for migration_helper in \
  scripts/deploy/application/remote-preflight.sh \
  scripts/deploy/application/remote/migrate-backend.sh \
  scripts/deploy/application/remote/migrate-cms.sh; do
  require_index_executable "$migration_helper"
done

package_check_dir="$(mktemp -d)"
trap 'rm -rf "$package_check_dir"' EXIT
install -d "$package_check_dir/payload/scripts/deploy/application/remote" "$package_check_dir/extracted"
cp "$root/scripts/deploy/application/remote/migrate-backend.sh" \
  "$root/scripts/deploy/application/remote/migrate-cms.sh" \
  "$package_check_dir/payload/scripts/deploy/application/remote/"
tar -C "$package_check_dir/payload" -czf "$package_check_dir/deployment-bundle.tgz" .
tar -C "$package_check_dir/extracted" -xzf "$package_check_dir/deployment-bundle.tgz"
for migration_helper in migrate-backend.sh migrate-cms.sh; do
  [[ -x "$package_check_dir/extracted/scripts/deploy/application/remote/$migration_helper" ]] || {
    echo "[FAIL] deployment bundle does not preserve $migration_helper executable mode" >&2
    exit 1
  }
done
require 'if \[\[ "\$component" == full \|\| "\$component" == backend \]\]; then' "$remote" 'Medusa work is scoped to full/backend'
require 'BACKEND_IMAGE_TAG|BACKEND_MIGRATION_IMAGE_TAG|CMS_IMAGE_TAG|STOREFRONT_IMAGE_TAG' "$remote" 'target-aware per-service image tags are rendered'
require 'record_successful_releases' "$remote" 'successful releases are recorded after target validation'
require 'BACKEND BACKEND_MIGRATION CMS STOREFRONT' "$cleanup" 'cleanup records are per service family'
require 'active Application deployment lock' "$cleanup" 'cleanup shares the canonical deployment lock'
require 'docker image rm "\$image_id"' "$cleanup" 'cleanup removes only exact image IDs'
! rg -q 'docker (system|image) prune|volume prune|network prune' "$cleanup" || { echo '[FAIL] cleanup contains a prohibited broad prune' >&2; exit 1; }
require 'classify_cross_bucket_denial\(\)' "$remote" 'one shared cross-bucket classifier exists'
require 'classify_cross_bucket_denial medusa "\$MINIO_STRAPI_BUCKET" 41 43' "$remote" 'Medusa checks the Strapi bucket'
require 'classify_cross_bucket_denial strapi "\$MINIO_MEDUSA_BUCKET" 42 44' "$remote" 'Strapi checks the Medusa bucket'
require 'Access Denied\.' "$remote" 'classifier recognizes the observed pinned-mc denial'
require '"SMS_PROVIDER"' "$runtime_env" 'SMS provider is part of protected Application runtime'
require '"KAVENEGAR_API_KEY"' "$runtime_env" 'Kavenegar API key is part of protected Application runtime'
require '"KAVENEGAR_OTP_TEMPLATE"' "$runtime_env" 'Kavenegar template is part of protected Application runtime'
require '"KAVENEGAR_REQUEST_TIMEOUT_MS"' "$runtime_env" 'Kavenegar timeout is part of protected Application runtime'
require 'function validateSmsProvider' "$runtime_env" 'runtime renderer validates production SMS configuration'
require 'SMS_PROVIDER: \$\{SMS_PROVIDER:\?SMS_PROVIDER is required\}' "$compose" 'backend Compose requires SMS provider'
require 'KAVENEGAR_API_KEY: \$\{KAVENEGAR_API_KEY:\?KAVENEGAR_API_KEY is required\}' "$compose" 'backend Compose requires Kavenegar API key'
require 'KAVENEGAR_OTP_TEMPLATE: \$\{KAVENEGAR_OTP_TEMPLATE:\?KAVENEGAR_OTP_TEMPLATE is required\}' "$compose" 'backend Compose requires Kavenegar template'
require 'KAVENEGAR_REQUEST_TIMEOUT_MS: \$\{KAVENEGAR_REQUEST_TIMEOUT_MS:-5000\}' "$compose" 'backend Compose passes Kavenegar timeout'
if sed -n '/  storefront:/,/  cms:/p' "$compose" | rg -q 'KAVENEGAR|SMS_PROVIDER'; then
  echo '[FAIL] Storefront receives a backend OTP provider variable' >&2
  exit 1
fi

classify_sanitized_mc_result() {
  local status=$1 diagnostic=$2 line access_denied=false
  [[ "$status" -ne 0 ]] || return 1
  while IFS= read -r line; do
    case "$line" in *"Access Denied."*) access_denied=true; break ;; esac
  done <<<"$diagnostic"
  [[ "$access_denied" == true ]]
}
classify_sanitized_mc_result 1 'mc: <ERROR> Unable to list folder. Access Denied.' || { echo '[FAIL] expected authorization denial' >&2; exit 1; }
for scenario in \
  '0|unexpected successful access' \
  '1|invalid access key' \
  '1|dial tcp: connection refused' \
  '124|context deadline exceeded' \
  '1|mc: internal error' \
  '1|'; do
  status=${scenario%%|*}
  diagnostic=${scenario#*|}
  if classify_sanitized_mc_result "$status" "$diagnostic"; then
    echo '[FAIL] non-authorization failure accepted' >&2
    exit 1
  fi
done

cleanup_result() {
  local exists=$1 task_owned=$2 running=$3 rm_status=$4 absent_after=$5 auto_removed=$6
  if [[ "$exists" == no ]]; then [[ "$auto_removed" == yes && "$absent_after" == yes ]]; return; fi
  [[ "$task_owned" == yes && "$running" == no && "$rm_status" == 0 && "$absent_after" == yes ]]
}
cleanup_result yes yes no 0 yes no || { echo '[FAIL] owned stopped container removal should pass' >&2; exit 1; }
cleanup_result no no no 1 yes yes || { echo '[FAIL] task-owned auto-removal should pass after exact absence verification' >&2; exit 1; }
for scenario in 'no yes no 0 yes no' 'yes yes no 0 no no' 'yes no no 0 yes no' 'yes yes yes 0 yes no' 'yes yes no 1 yes no'; do
  if cleanup_result $scenario; then
    echo '[FAIL] invalid cleanup lifecycle accepted' >&2
    exit 1
  fi
done

echo '[PASS] canonical Storefront preflight contract assertions'
