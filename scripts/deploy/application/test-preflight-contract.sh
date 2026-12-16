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
  grep -Eq -- "$pattern" "$file" || { echo "[FAIL] $description" >&2; exit 1; }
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
require 'bash -s -- .*\$component.*remote-preflight\.sh' "$wrapper" 'wrapper invokes the read-only remote preflight directly'
require_before 'if \[\[ "\$mode" == --preflight-only \]\]; then' 'bundle="\$\(mktemp -d\)"' "$wrapper" 'wrapper avoids deployment bundle staging for preflight-only'
require 'exec "\$repo/scripts/deploy/application/remote-preflight\.sh" "\$component" "\$expected_commit"' "$remote" 'staged remote deployer delegates the immutable expected commit to the read-only runner'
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
require 'configured_infra = os\.environ\['"'"'INFRASTRUCTURE_VPS_PRIVATE_IP'"'"'\]' "$preflight" 'preflight reads the configured Infrastructure private IP as authoritative topology data'
require 'def rfc1918\(address\)' "$preflight" 'preflight validates configured Application and Infrastructure addresses as RFC1918'
require 'MEDUSA_DATABASE_URL' "$preflight" 'preflight validates Medusa PostgreSQL routing'
require 'STRAPI_DATABASE_URL' "$preflight" 'preflight validates Strapi PostgreSQL routing'
require 'database\.hostname != configured_infra.*database\.port != 5432' "$preflight" 'preflight blocks PostgreSQL endpoints that differ from the configured Infrastructure address'
require 'redis\.hostname != configured_infra.*redis\.port != 6379' "$preflight" 'preflight blocks Redis endpoints that differ from the configured Infrastructure address'
require 'RejectRedirects' "$preflight" 'MinIO diagnostics reject redirects before following them'
require 'configured Application private IP is not assigned' "$preflight" 'preflight proves the configured Application private IP is assigned'
require 'docker inspect --format' "$preflight" 'preflight inspects Application Docker port bindings'
require 'ss -lntp' "$preflight" 'preflight inspects listener ownership and public bindings'
require "'80/tcp=:80'|'443/tcp=:443'" "$preflight" 'preflight accepts only Docker default-host forms for expected Nginx HTTP/S bindings'
require 'GIT_OPTIONAL_LOCKS=0 git -c core\.fsmonitor=false -c core\.untrackedCache=false -C "\$repo" status --porcelain' "$preflight" 'preflight checks Git cleanliness without refreshing the index or invoking configured hooks'
require 'existing Application source cleanliness is unverifiable' "$preflight" 'preflight fails closed when Git cleanliness cannot be determined'
require 'ip route get "\$infra_ip" from "\$application_private_ip"' "$preflight" 'preflight constrains Infrastructure routing to the configured Application private IP'
require 'route_has_src=false' "$preflight" 'preflight distinguishes explicit route src output from forced-route output'
require 'src\|from' "$preflight" 'preflight validates exact route source tokens'
require 'Docker port bindings inspected for' "$preflight" 'preflight redacts Docker port mappings from operator output'
require 'docker stats --no-stream --format '\''\{\{\.MemUsage\}\}'\''' "$preflight" 'preflight requests aggregate Docker memory data without container identities'
! rg -q '\. "\$runtime"|source "\$runtime"' "$preflight" || { echo '[FAIL] preflight shell-sources protected runtime data' >&2; exit 1; }
require 'scripts/deploy/shared/dotenv\.py' "$preflight" 'preflight uses the non-evaluating protected runtime parser'
require '\[\[ -f "\$dotenv_reader" && -r "\$dotenv_reader" \]\]' "$preflight" 'preflight requires a readable regular-file runtime parser'
! rg -q '\[\[ -x "\$dotenv_reader" \]\]' "$preflight" || { echo '[FAIL] preflight incorrectly requires the Python runtime parser to be executable' >&2; exit 1; }
require 'urllib\.request\.ProxyHandler\(\{\}\)' "$preflight" 'MinIO diagnostics disable inherited proxy routing'
require 'preflight diagnostic image is not present locally' "$preflight" 'missing diagnostic image fails closed with a target-specific message'
require 'minio_preflight_pull_options\+=\(--pull=never\)' "$remote" 'preflight-only MinIO run disables pulling'
require 'git -C "\$repo" fetch --prune origin' "$remote" 'existing checkout fetches only through its operator-managed origin'
require 'bootstrap of a missing Application source checkout' "$remote" 'missing checkout requires a deployment repository URL only for bootstrap'
! rg -q 'git_remote_helper|git-remote\.py|remote\.origin\.(url|pushurl)|git config .*remote\.origin|persist_canonical_origin|canonicalize_deployment_origin' "$wrapper" "$remote" "$preflight" || { echo '[FAIL] deployment tooling still enforces or modifies operator-managed Git remotes' >&2; exit 1; }
! rg -q -- '-c remote\.origin\.url' "$remote" || { echo '[FAIL] existing checkout overrides its operator-managed origin for fetch' >&2; exit 1; }
! rg -q '^const deploymentRequired = .*DEPLOYMENT_GIT_REPOSITORY' "$runtime_env" || { echo '[FAIL] deployment repository URL remains mandatory for existing checkouts' >&2; exit 1; }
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
require 'docker exec -e REDIS_URL="\$redis_url" "\$backend_preflight_container"' "$preflight" 'Backend preflight passes protected Redis input explicitly through docker exec'
require 'docker exec -e STRAPI_DATABASE_URL="\$strapi_database_url" "\$cms_preflight_container"' "$preflight" 'CMS preflight passes protected PostgreSQL input explicitly through docker exec'
require 'label=com\.docker\.compose\.project=pet-shop' "$preflight" 'target diagnostics are limited to the Application Compose project'
[[ "$preflight_exit_line" -gt "$(grep -n -m1 '^case "\$component" in$' "$preflight" | tail -1 | cut -d: -f1)" ]] || { echo '[FAIL] canonical preflight exit precedes target diagnostics' >&2; exit 1; }
require 'compose_logged storefront-build build storefront' "$remote" 'Storefront build remains canonical'
[[ -x "$root/scripts/deploy/application/remote/health-check.sh" ]] || { echo '[FAIL] health-check helper must be executable for direct canonical invocation' >&2; exit 1; }
require 'run_logged backend-migration env PETSHOP_RUNTIME_ENV_FILE="\$runtime" \./scripts/deploy/application/remote/migrate-backend\.sh' "$remote" 'Backend migration helper is directly invoked by the canonical deployment'
require 'run_logged cms-migration env PETSHOP_RUNTIME_ENV_FILE="\$runtime" \./scripts/deploy/application/remote/migrate-cms\.sh' "$remote" 'CMS migration helper is directly invoked by the canonical deployment'

wrapper_test_dir="$(mktemp -d)"
trap 'rm -rf "$wrapper_test_dir"' EXIT
install -d "$wrapper_test_dir/bin" "$wrapper_test_dir/scripts/deploy/application"
cp "$wrapper" "$wrapper_test_dir/scripts/deploy/application.sh"
cp "$preflight" "$wrapper_test_dir/scripts/deploy/application/remote-preflight.sh"
touch "$wrapper_test_dir/.env.production" "$wrapper_test_dir/test.pem" "$wrapper_test_dir/known_hosts"
cat >"$wrapper_test_dir/bin/node" <<'EOF'
#!/usr/bin/env bash
case "$*" in
  *APPLICATION_VPS_PUBLIC_HOST*) echo test-host ;;
  *APPLICATION_VPS_SSH_USER*) echo test-user ;;
  *APPLICATION_VPS_SSH_PORT*) echo 22 ;;
  *VERIFIED_KNOWN_HOSTS_FILE*) echo "${WRAPPER_TEST_DIR}/known_hosts" ;;
  *DEPLOYMENT_GIT_REF*) echo 1111111111111111111111111111111111111111 ;;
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
if [[ "$*" == *"sudo bash -s -- "* ]]; then
  cat >"${WRAPPER_TEST_DIR}/preflight.stdin"
fi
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
cat >"$wrapper_test_dir/bin/git" <<'EOF'
#!/usr/bin/env bash
echo 1111111111111111111111111111111111111111
EOF
chmod 0755 "$wrapper_test_dir/bin/"*
PATH="$wrapper_test_dir/bin:$PATH" WRAPPER_TEST_DIR="$wrapper_test_dir" APPLICATION_ENV_FILE="$wrapper_test_dir/.env.production" bash "$wrapper_test_dir/scripts/deploy/application.sh" backend --preflight-only
cmp -s "$preflight" "$wrapper_test_dir/preflight.stdin" || { echo '[FAIL] wrapper preflight did not invoke the dedicated remote runner' >&2; exit 1; }
! rg -q 'staging|tar -xzf|remote-deploy\.sh' "$wrapper_test_dir/ssh.log" || { echo '[FAIL] wrapper preflight reached normal remote staging' >&2; exit 1; }
rg -q "sudo bash -s -- 'backend' '1111111111111111111111111111111111111111'" "$wrapper_test_dir/ssh.log" || { echo '[FAIL] wrapper preflight did not pass an immutable expected commit' >&2; exit 1; }

preflight_test_dir="$(mktemp -d)"
trap 'rm -rf "$wrapper_test_dir" "$preflight_test_dir"' EXIT
preflight_root="$preflight_test_dir/application"
install -d "$preflight_root/repository" "$preflight_root/runtime" "$preflight_test_dir/bin" "$preflight_test_dir/python" "$preflight_root/repository/scripts/deploy/shared"
sed "s|root=/opt/pet-shop-application|root=$preflight_root|" "$preflight" >"$preflight_test_dir/remote-preflight.sh"
chmod 0755 "$preflight_test_dir/remote-preflight.sh"
dotenv_fixture="$preflight_root/repository/scripts/deploy/shared/dotenv.py"
cp -p "$root/scripts/deploy/shared/dotenv.py" "$dotenv_fixture"
[[ -f "$dotenv_fixture" && -r "$dotenv_fixture" && ! -x "$dotenv_fixture" ]] || { echo '[FAIL] hermetic runtime parser fixture must preserve the readable non-executable source mode' >&2; exit 1; }
touch "$preflight_root/deploy.lock"
git -C "$preflight_root/repository" init -q
git -C "$preflight_root/repository" config user.email preflight@example.invalid
git -C "$preflight_root/repository" config user.name 'Preflight Contract'
install -d "$preflight_root/repository/apps/backend"
cat >"$preflight_root/repository/apps/backend/medusa-config.ts" <<'EOF'
redisUrl: process.env.REDIS_URL
@medusajs/medusa/event-bus-redis
@medusajs/medusa/workflow-engine-redis
@medusajs/medusa/locking
@medusajs/medusa/locking-postgres
EOF
touch "$preflight_root/repository/first"
git -C "$preflight_root/repository" add first apps/backend/medusa-config.ts scripts/deploy/shared/dotenv.py
git -C "$preflight_root/repository" commit -qm first
previous_commit="$(git -C "$preflight_root/repository" rev-parse HEAD)"
touch "$preflight_root/repository/second"
git -C "$preflight_root/repository" add second
git -C "$preflight_root/repository" commit -qm second
expected_commit="$(git -C "$preflight_root/repository" rev-parse HEAD)"
real_git="$(command -v git)"
git -C "$preflight_root/repository" remote add origin https://example.invalid/pet-shop.git
cp "$preflight_root/repository/.git/index" "$preflight_test_dir/index-before"
cat >"$preflight_test_dir/fsmonitor-hook" <<'EOF'
#!/usr/bin/env bash
touch "${PREFLIGHT_TEST_DIR}/fsmonitor-marker"
EOF
chmod 0755 "$preflight_test_dir/fsmonitor-hook"
git -C "$preflight_root/repository" config core.fsmonitor "$preflight_test_dir/fsmonitor-hook"

cat >"$preflight_test_dir/bin/docker" <<'EOF'
#!/usr/bin/env bash
case "${1:-}" in
  version) exit 0 ;;
  compose) exit 0 ;;
  ps)
    [[ "${DOCKER_PS_MODE:-success}" != unavailable ]] || exit 1
    case " $* " in
      *com.docker.compose.service=backend*) printf '%s\n' backend-container ;;
      *com.docker.compose.service=cms*) printf '%s\n' cms-container ;;
      *) case "${DOCKER_BINDING_FIXTURE:-}" in
        unlabeled-cms) printf '%s\n' unlabeled-cms ;;
        unlabeled-storefront) printf '%s\n' unlabeled-storefront ;;
        labelled-app) printf '%s\n' labelled-backend ;;
        foreign-http) printf '%s\n' foreign-http ;;
        trusted-nginx-default) printf '%s\n' trusted-nginx ;;
        trusted-nginx-wrong-port) printf '%s\n' trusted-nginx-wrong-port ;;
        trusted-nginx-udp) printf '%s\n' trusted-nginx-udp ;;
      esac ;;
    esac
    ;;
  volume|network) [[ "${DOCKER_LIST_MODE:-success}" != unavailable ]] || exit 1 ;;
  inspect)
    [[ "${DOCKER_INSPECT_MODE:-success}" != unavailable ]] || exit 1
    case " $* " in
      *' unlabeled-cms '*) printf '%s\n' '|manual||pet-shop-cms:source-test|1337/tcp=0.0.0.0:1337' ;;
      *' unlabeled-storefront '*) printf '%s\n' '|manual||pet-shop-storefront:source-test|8000/tcp=0.0.0.0:8000' ;;
      *' labelled-backend '*) printf '%s\n' 'pet-shop|backend|/pet-shop-backend-1|pet-shop-backend:source-test|9000/tcp=0.0.0.0:9000' ;;
      *' foreign-http '*) printf '%s\n' '|manual|/foreign-http|foreign:test|80/tcp=0.0.0.0:80' ;;
      *' trusted-nginx '*) printf '%s\n' 'pet-shop|nginx|/pet-shop-nginx|nginx:1.30.9-alpine|80/tcp=:80 443/tcp=:443' ;;
      *' trusted-nginx-wrong-port '*) printf '%s\n' 'pet-shop|nginx|/pet-shop-nginx|nginx:1.30.9-alpine|80/tcp=:81' ;;
      *' trusted-nginx-udp '*) printf '%s\n' 'pet-shop|nginx|/pet-shop-nginx|nginx:1.27.5-alpine|80/udp=:80' ;;
      *) printf '%s\n' 'backend ' ;;
    esac
    ;;
  image) [[ "${2:-}" == inspect ]] && exit 0 ;;
  stats)
    [[ "${DOCKER_STATS_MODE:-success}" == unavailable ]] && exit 1
    [[ "${DOCKER_STATS_MODE:-success}" == empty ]] && exit 0
    printf '%s\n' '20MiB / 1GiB'
    ;;
  exec) exit 0 ;;
esac
EOF
cat >"$preflight_test_dir/bin/git" <<'EOF'
#!/usr/bin/env bash
if [[ "${GIT_STATUS_MODE:-success}" == unavailable && " $* " == *' status --porcelain '* ]]; then
  exit 1
fi
if [[ "${GIT_STATUS_MODE:-success}" == clean && " $* " == *' status --porcelain '* ]]; then
  exit 0
fi
exec "$REAL_GIT" "$@"
EOF
cat >"$preflight_test_dir/bin/ip" <<'EOF'
#!/usr/bin/env bash
case " $* " in
  *' -4 -o addr show '*) printf '%s\n' '2: eth1    inet 10.10.0.10/24 brd 10.10.0.255 scope global eth1' ;;
  *' route get '*)
    case "${ROUTE_OUTPUT_MODE:-src}" in
      src) printf '%s\n' "10.0.0.215 via 10.10.0.1 dev eth1 src ${ROUTE_SOURCE:-10.10.0.10}" ;;
      from-only) printf '%s\n' "10.0.0.215 from 10.10.0.10 via 10.10.0.1 dev eth1" ;;
      wrong-from) printf '%s\n' '10.0.0.215 from 10.10.0.11 via 10.10.0.1 dev eth1' ;;
      wrong-src-with-correct-from) printf '%s\n' '10.0.0.215 from 10.10.0.10 via 10.10.0.1 dev eth1 src 10.10.0.11' ;;
      no-source-token) printf '%s\n' '10.0.0.215 via 10.10.0.1 dev eth1' ;;
      *) exit 99 ;;
    esac
    ;;
  *) exit 0 ;;
esac
EOF
cat >"$preflight_test_dir/bin/ps" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
cat >"$preflight_test_dir/bin/flock" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
cat >"$preflight_test_dir/bin/awk" <<'EOF'
#!/usr/bin/env bash
case " $* " in
  *MemAvailable*) printf '%s\n' 2048 ;;
  *NR==2*) printf '%s\n' 16384 ;;
  *) /usr/bin/awk "$@" ;;
esac
EOF
cat >"$preflight_test_dir/bin/ss" <<'EOF'
#!/usr/bin/env bash
if [[ "${DOCKER_BINDING_FIXTURE:-}" == trusted-nginx-default && " $* " == *' -lntp '* ]]; then
  printf '%s\n' 'LISTEN 0 4096 0.0.0.0:80 0.0.0.0:* users:(("docker-proxy",pid=1,fd=4))'
  printf '%s\n' 'LISTEN 0 4096 [::]:443 [::]:* users:(("docker-proxy",pid=1,fd=4))'
fi
exit 0
EOF
cat >"$preflight_test_dir/bin/sudo" <<'EOF'
#!/usr/bin/env bash
printf 'sudo %s\n' "$*" >>"${PREFLIGHT_STUB_LOG}"
[[ "${1:-}" == ufw ]] || exit 99
exec "$@"
EOF
cat >"$preflight_test_dir/bin/ufw" <<'EOF'
#!/usr/bin/env bash
printf 'ufw %s\n' "$*" >>"${PREFLIGHT_STUB_LOG}"
[[ "$*" == 'status verbose' ]] || exit 99
printf '%s\n' 'Status: inactive'
EOF
cat >"$preflight_test_dir/bin/timeout" <<'EOF'
#!/usr/bin/env bash
while [[ "${1:-}" == -* || "${1:-}" =~ ^[0-9]+s?$ ]]; do shift; done
[[ "${1:-}" == bash ]] && exit 0
exec "$@"
EOF
chmod 0755 "$preflight_test_dir/bin/"*

cat >"$preflight_test_dir/python/sitecustomize.py" <<'EOF'
import os
from email.message import Message
import urllib.request

request_count = 0

class Response:
    def __init__(self, code, body, location=None):
        self.code = code
        self.status = code
        self.reason = 'contract response'
        self.msg = self.reason
        self._body = body
        self.headers = Message()
        if location:
            self.headers['Location'] = location
    def read(self, _amount=-1): return self._body
    def info(self): return self.headers
    def geturl(self): return 'http://10.0.0.215:9000/'
    def close(self): pass
    def __enter__(self): return self
    def __exit__(self, _type, _value, _traceback): self.close()

def http_open(_handler, _request):
    global request_count
    request_count += 1
    if os.environ.get('PREFLIGHT_HTTP_MODE') == 'redirect':
        return Response(302, b'', 'http://203.0.113.9/')
    if request_count <= 2:
        return Response(200, b'')
    return Response(403, b'AccessDenied')

urllib.request.HTTPHandler.http_open = http_open
EOF

write_preflight_runtime() {
  local infra=${1:-10.0.0.215} database_port=${2:-5432} redis_port=${3:-6379} minio_port=${4:-9000} database_scheme=${5:-postgresql}
  cat >"$preflight_root/runtime/.env.runtime" <<EOF
APPLICATION_VPS_PRIVATE_IP='10.10.0.10'
INFRASTRUCTURE_VPS_PRIVATE_IP='$infra'
REDIS_URL='redis://:dummy@10.0.0.215:$redis_port/0'
MINIO_S3_ENDPOINT='http://10.0.0.215:$minio_port'
MEDUSA_DATABASE_URL='$database_scheme://pet-shop-backend:dummy@10.0.0.215:$database_port/pet-shop-backend'
STRAPI_DATABASE_URL='postgresql://pet-shop-strapi:dummy@10.0.0.215:$database_port/pet-shop-strapi'
MEDUSA_MINIO_ACCESS_KEY='dummy-medusa-key'
MEDUSA_MINIO_SECRET_KEY='dummy-medusa-secret'
STRAPI_MINIO_ACCESS_KEY='dummy-strapi-key'
STRAPI_MINIO_SECRET_KEY='dummy-strapi-secret'
MINIO_MEDUSA_BUCKET='medusa'
MINIO_STRAPI_BUCKET='strapi'
EOF
}
run_remote_preflight() {
  local target=$1 commit=$2
  set +e
  preflight_output="$(PATH="$preflight_test_dir/bin:$PATH" REAL_GIT="$real_git" PYTHONPATH="$preflight_test_dir/python" PREFLIGHT_TEST_DIR="$preflight_test_dir" PREFLIGHT_STUB_LOG="$preflight_test_dir/stub.log" HTTP_PROXY=http://proxy.invalid HTTPS_PROXY=http://proxy.invalid http_proxy=http://proxy.invalid https_proxy=http://proxy.invalid "$preflight_test_dir/remote-preflight.sh" "$target" "$commit" 2>&1)"
  preflight_status=$?
  set -e
}
expect_remote_pass() {
  [[ "$preflight_status" -eq 0 ]] || { echo "[FAIL] $1: $preflight_output" >&2; exit 1; }
  [[ "$preflight_output" == *'canonical read-only preflight completed'* ]] || { echo "[FAIL] $1 did not reach explicit success: $preflight_output" >&2; exit 1; }
}
expect_remote_block() {
  [[ "$preflight_status" -ne 0 && "$preflight_output" == *'[BLOCKED]'* ]] || { echo "[FAIL] $1 did not fail closed: $preflight_output" >&2; exit 1; }
}

write_preflight_runtime
for target in backend cms storefront; do
  PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight "$target" "$expected_commit"
  expect_remote_pass "valid $target remote preflight"
  [[ "$preflight_output" == *'Docker port bindings inspected for'* && "$preflight_output" != *'10.0.0.215'* && "$preflight_output" != *'pet-shop-backend'* ]] || { echo '[FAIL] Docker inspection or resource output was not redacted' >&2; exit 1; }
done
dotenv_fixture_mode="$(stat -f '%Lp' "$dotenv_fixture" 2>/dev/null || stat -c '%a' "$dotenv_fixture")"
chmod 000 "$dotenv_fixture"
write_preflight_runtime
GIT_STATUS_MODE=clean PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight storefront "$expected_commit"
expect_remote_block 'unavailable protected runtime parser'
[[ "$preflight_output" == *'protected runtime parser is unavailable for read-only preflight'* ]] || { echo '[FAIL] unavailable parser did not use the redacted runtime-parser block' >&2; exit 1; }
[[ "$preflight_output" != *'canonical read-only preflight completed'* ]] || { echo '[FAIL] unavailable runtime parser reached preflight success' >&2; exit 1; }
chmod "$dotenv_fixture_mode" "$dotenv_fixture"
for operator_origin in 'git@example.invalid:owner/repo.git' 'https://operator:managed@example.invalid/owner/repo.git?access=opaque#fragment'; do
  git -C "$preflight_root/repository" remote set-url origin "$operator_origin"
  git -C "$preflight_root/repository" config --replace-all remote.origin.pushurl "$operator_origin"
  write_preflight_runtime
  PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight storefront "$expected_commit"
  expect_remote_pass 'operator-managed persisted origin format'
done
git -C "$preflight_root/repository" config --unset-all remote.origin.pushurl
cmp -s "$preflight_test_dir/index-before" "$preflight_root/repository/.git/index" || { echo '[FAIL] read-only preflight changed the Git index' >&2; exit 1; }
[[ ! -e "$preflight_test_dir/fsmonitor-marker" ]] || { echo '[FAIL] read-only preflight invoked the configured Git fsmonitor hook' >&2; exit 1; }
rg -Fx 'sudo ufw status verbose' "$preflight_test_dir/stub.log" >/dev/null || { echo '[FAIL] hermetic preflight did not use the sudo stub for UFW inspection' >&2; exit 1; }
rg -Fx 'ufw status verbose' "$preflight_test_dir/stub.log" >/dev/null || { echo '[FAIL] hermetic preflight did not use the UFW stub' >&2; exit 1; }
write_preflight_runtime
DOCKER_BINDING_FIXTURE=trusted-nginx-default PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight storefront "$expected_commit"
expect_remote_pass 'trusted Nginx default-host bindings'
DOCKER_BINDING_FIXTURE=trusted-nginx-wrong-port PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight storefront "$expected_commit"
expect_remote_block 'trusted Nginx default-host wrong host port'
DOCKER_BINDING_FIXTURE=trusted-nginx-udp PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight storefront "$expected_commit"
expect_remote_block 'trusted Nginx default-host UDP binding'
write_preflight_runtime
GIT_STATUS_MODE=unavailable PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight storefront "$expected_commit"
expect_remote_block 'unverifiable Git source cleanliness'
[[ "$preflight_output" == *'existing Application source cleanliness is unverifiable'* ]] || { echo '[FAIL] Git status failure did not use the redacted cleanliness block' >&2; exit 1; }
[[ "$preflight_output" != *'canonical read-only preflight completed'* ]] || { echo '[FAIL] unverifiable Git cleanliness reached preflight success' >&2; exit 1; }
write_preflight_runtime
ROUTE_SOURCE=10.10.0.11 PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'wrong Application private route source'
write_preflight_runtime
ROUTE_OUTPUT_MODE=from-only PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_pass 'forced private route reported with from only'
write_preflight_runtime
ROUTE_OUTPUT_MODE=wrong-from PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'wrong forced private route source'
write_preflight_runtime
ROUTE_OUTPUT_MODE=wrong-src-with-correct-from PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'wrong explicit private route source overrides matching from token'
write_preflight_runtime
ROUTE_OUTPUT_MODE=no-source-token PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'missing private route source token'
write_preflight_runtime
perl -0pi -e "s|APPLICATION_VPS_PRIVATE_IP='[^']*'|APPLICATION_VPS_PRIVATE_IP='203.0.113.10'|" "$preflight_root/runtime/.env.runtime"
PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'non-private Application source address'
write_preflight_runtime
DOCKER_BINDING_FIXTURE=unlabeled-cms PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'unlabelled CMS public host binding'
DOCKER_BINDING_FIXTURE=unlabeled-storefront PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'unlabelled Storefront public host binding'
DOCKER_BINDING_FIXTURE=labelled-app PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'Compose-labelled Backend public host binding'
DOCKER_BINDING_FIXTURE=foreign-http PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'foreign public HTTP host binding'
write_preflight_runtime
DOCKER_PS_MODE=unavailable PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight storefront "$expected_commit"
expect_remote_block 'unavailable Docker container listing'
DOCKER_LIST_MODE=unavailable PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight storefront "$expected_commit"
expect_remote_block 'unavailable Docker topology listing'
DOCKER_BINDING_FIXTURE=unlabeled-cms DOCKER_INSPECT_MODE=unavailable PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'unavailable Docker binding inspection'
write_preflight_runtime 10.0.0.216
PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'mismatched Infrastructure private IP'
write_preflight_runtime
perl -0pi -e "s|MEDUSA_DATABASE_URL='[^']*'|MEDUSA_DATABASE_URL='not-a-url'|" "$preflight_root/runtime/.env.runtime"
PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'malformed database URL'
for port_case in '5433 6379 9000' '5432 6380 9000' '5432 6379 9001'; do
  write_preflight_runtime 10.0.0.215 $port_case
  PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
  expect_remote_block "invalid protected dependency port $port_case"
done
write_preflight_runtime
printf "MEDUSA_MINIO_S3_ENDPOINT='http://10.0.0.216:9000'\n" >>"$preflight_root/runtime/.env.runtime"
PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'mismatched optional Medusa MinIO endpoint'
write_preflight_runtime
printf "STRAPI_MINIO_S3_ENDPOINT='http://10.0.0.215:9001'\n" >>"$preflight_root/runtime/.env.runtime"
PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight cms "$expected_commit"
expect_remote_block 'invalid optional Strapi MinIO endpoint port'
write_preflight_runtime
printf 'UNRELATED_MALICIOUS=$(touch %s/malicious-marker)\n' "$preflight_test_dir" >>"$preflight_root/runtime/.env.runtime"
PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight storefront "$expected_commit"
expect_remote_pass 'non-evaluating protected runtime parser'
[[ ! -e "$preflight_test_dir/malicious-marker" ]] || { echo '[FAIL] protected runtime payload was evaluated by the shell' >&2; exit 1; }
printf 'MALFORMED_RUNTIME_ENTRY\n' >>"$preflight_root/runtime/.env.runtime"
PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight storefront "$expected_commit"
expect_remote_block 'malformed protected runtime'
write_preflight_runtime
PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend ''
expect_remote_block 'missing expected immutable commit'
PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend 2222222222222222222222222222222222222222
expect_remote_block 'unavailable expected immutable commit'
PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=success run_remote_preflight backend "$previous_commit"
expect_remote_block 'mismatched expected immutable commit'
PREFLIGHT_HTTP_MODE=redirect DOCKER_STATS_MODE=success run_remote_preflight backend "$expected_commit"
expect_remote_block 'MinIO redirect response'
PREFLIGHT_HTTP_MODE=success DOCKER_STATS_MODE=unavailable run_remote_preflight backend "$expected_commit"
expect_remote_block 'unavailable Docker memory diagnostic'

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
require '"WALLET_ADJUSTMENT_OPERATOR_IDS"' "$runtime_env" 'wallet adjustment operator IDs are part of protected Application runtime'
require '"WALLET_TOP_UP_SEP_MIN_AMOUNT"' "$runtime_env" 'wallet SEP min amount is part of protected Application runtime'
require '"WALLET_TOP_UP_SEP_MAX_AMOUNT"' "$runtime_env" 'wallet SEP max amount is part of protected Application runtime'
require '"WALLET_TOP_UP_SEP_RATE_LIMIT_MAX"' "$runtime_env" 'wallet SEP rate limit max is part of protected Application runtime'
require '"WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS"' "$runtime_env" 'wallet SEP rate limit window is part of protected Application runtime'
require 'function validateWalletTopUpSepConfig' "$runtime_env" 'runtime renderer validates wallet top-up SEP configuration'
require 'WALLET_TOP_UP_SEP_LIVE_ADMISSION: \$\{WALLET_TOP_UP_SEP_LIVE_ADMISSION:-false\}' "$compose" 'backend Compose passes wallet SEP live admission switch'
require 'WALLET_TOP_UP_SEP_ADMISSION_PAUSED: \$\{WALLET_TOP_UP_SEP_ADMISSION_PAUSED:-false\}' "$compose" 'backend Compose passes wallet SEP pause switch'
require 'WALLET_TOP_UP_SEP_MIN_AMOUNT: \$\{WALLET_TOP_UP_SEP_MIN_AMOUNT:-10000\}' "$compose" 'backend Compose passes wallet SEP min amount with default'
require 'WALLET_TOP_UP_SEP_MAX_AMOUNT: \$\{WALLET_TOP_UP_SEP_MAX_AMOUNT:-1000000000\}' "$compose" 'backend Compose passes wallet SEP max amount with default'
require 'WALLET_TOP_UP_SEP_RATE_LIMIT_MAX: \$\{WALLET_TOP_UP_SEP_RATE_LIMIT_MAX:-10\}' "$compose" 'backend Compose passes wallet SEP rate limit max with default'
require 'WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS: \$\{WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS:-600000\}' "$compose" 'backend Compose passes wallet SEP rate limit window with default'
require 'WALLET_ADJUSTMENT_OPERATOR_IDS: \$\{WALLET_ADJUSTMENT_OPERATOR_IDS:-\}' "$compose" 'backend Compose passes wallet adjustment operator IDs'
if sed -n '/  storefront:/,/  cms:/p' "$compose" | rg -q 'WALLET_TOP_UP_SEP|WALLET_ADJUSTMENT_OPERATOR_IDS'; then
  echo '[FAIL] Storefront receives a backend wallet top-up SEP variable' >&2
  exit 1
fi
if rg -q 'WALLET_TOP_UP_SEP_.*ALLOWLIST|WALLET_TOP_UP_CUSTOMER_ALLOWLIST|SEP_WALLET_TOP_UP_RESOLUTION_OPERATOR_IDS' "$runtime_env" "$compose"; then
  echo '[FAIL] unexpected customer allowlist or deprecated wallet resolution operator list found in runtime or Compose configuration' >&2
  exit 1
fi

wtu_test_dir="$(mktemp -d)"
trap 'rm -rf "$wrapper_test_dir" "$preflight_test_dir" "$package_check_dir" "$wtu_test_dir"' EXIT
write_wtu_env() {
  local extra=${1:-}
  cat >"$wtu_test_dir/synth.env" <<EOF
APPLICATION_VPS_PUBLIC_HOST=app.example.test
APPLICATION_VPS_SSH_USER=deploy
APPLICATION_VPS_SSH_PORT=22
APPLICATION_VPS_PRIVATE_IP=10.10.0.10
INFRASTRUCTURE_VPS_PRIVATE_IP=10.0.0.215
REDIS_PASSWORD=0123456789abcdef0123456789abcdef
MAIN_DOMAIN=shop.example.test
MEDUSA_PANEL_DOMAIN=panel.example.test
STRAPI_PANEL_DOMAIN=cms.example.test
MEDUSA_DATABASE_URL=postgresql://pet-shop-backend:secret@10.0.0.215:5432/pet-shop-backend
STRAPI_DATABASE_URL=postgresql://pet-shop-strapi:secret@10.0.0.215:5432/pet-shop-strapi
MINIO_MEDUSA_ACCESS_KEY=medusa-key
MINIO_MEDUSA_SECRET_KEY=medusa-secret
MINIO_STRAPI_ACCESS_KEY=strapi-key
MINIO_STRAPI_SECRET_KEY=strapi-secret
MINIO_MEDUSA_BUCKET=pet-shop-medusa
MINIO_STRAPI_BUCKET=pet-shop-strapi
MEDUSA_JWT_SECRET=jwt-secret-synth
MEDUSA_COOKIE_SECRET=cookie-secret-synth
OTP_HASH_SECRET=otp-secret-synth
SMS_PROVIDER=kavenegar
KAVENEGAR_API_KEY=kavenegar-synth
KAVENEGAR_OTP_TEMPLATE=pawslandotp
STRAPI_REVALIDATE_SECRET=reval-synth
STRAPI_VIEW_INCREMENT_SECRET=view-synth
STRAPI_APP_KEYS=k1,k2
STRAPI_API_TOKEN_SALT=salt1
STRAPI_ADMIN_JWT_SECRET=jwt1
STRAPI_TRANSFER_TOKEN_SALT=salt2
STRAPI_JWT_SECRET=jwt2
STRAPI_ENCRYPTION_KEY=enc1
WALLET_TOP_UP_SEP_LIVE_ADMISSION=true
WALLET_TOP_UP_SEP_ADMISSION_PAUSED=false
WALLET_ADJUSTMENT_OPERATOR_IDS=usr_fin_1,usr_fin_2
WALLET_TOP_UP_SEP_MIN_AMOUNT=50000
WALLET_TOP_UP_SEP_MAX_AMOUNT=2500000
WALLET_TOP_UP_SEP_RATE_LIMIT_MAX=4
WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS=120000
$extra
EOF
}
write_wtu_env
node "$runtime_env" --render "$wtu_test_dir/synth.env" >"$wtu_test_dir/rendered.env"
rg -Fx "WALLET_TOP_UP_SEP_LIVE_ADMISSION='true'" "$wtu_test_dir/rendered.env" >/dev/null || { echo '[FAIL] missing rendered WALLET_TOP_UP_SEP_LIVE_ADMISSION' >&2; exit 1; }
rg -Fx "WALLET_TOP_UP_SEP_ADMISSION_PAUSED='false'" "$wtu_test_dir/rendered.env" >/dev/null || { echo '[FAIL] missing rendered WALLET_TOP_UP_SEP_ADMISSION_PAUSED' >&2; exit 1; }
rg -Fx "WALLET_ADJUSTMENT_OPERATOR_IDS='usr_fin_1,usr_fin_2'" "$wtu_test_dir/rendered.env" >/dev/null || { echo '[FAIL] missing rendered WALLET_ADJUSTMENT_OPERATOR_IDS' >&2; exit 1; }
rg -Fx "WALLET_TOP_UP_SEP_MIN_AMOUNT='50000'" "$wtu_test_dir/rendered.env" >/dev/null || { echo '[FAIL] missing rendered WALLET_TOP_UP_SEP_MIN_AMOUNT' >&2; exit 1; }
rg -Fx "WALLET_TOP_UP_SEP_MAX_AMOUNT='2500000'" "$wtu_test_dir/rendered.env" >/dev/null || { echo '[FAIL] missing rendered WALLET_TOP_UP_SEP_MAX_AMOUNT' >&2; exit 1; }
rg -Fx "WALLET_TOP_UP_SEP_RATE_LIMIT_MAX='4'" "$wtu_test_dir/rendered.env" >/dev/null || { echo '[FAIL] missing rendered WALLET_TOP_UP_SEP_RATE_LIMIT_MAX' >&2; exit 1; }
rg -Fx "WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS='120000'" "$wtu_test_dir/rendered.env" >/dev/null || { echo '[FAIL] missing rendered WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS' >&2; exit 1; }
rg -Fx "BACKEND_PUBLIC_URL='https://panel.example.test'" "$wtu_test_dir/rendered.env" >/dev/null || { echo '[FAIL] missing rendered BACKEND_PUBLIC_URL' >&2; exit 1; }
rg -Fx "APP_PUBLIC_URL='https://shop.example.test'" "$wtu_test_dir/rendered.env" >/dev/null || { echo '[FAIL] missing rendered APP_PUBLIC_URL' >&2; exit 1; }
if rg -q '^STOREFRONT_PAYMENT_RESULT_URL=' "$wtu_test_dir/rendered.env"; then
  echo '[FAIL] runtime unexpectedly renders STOREFRONT_PAYMENT_RESULT_URL' >&2
  exit 1
fi
rg -Fx "PAYMENT_PROVIDER_MODE='disabled'" "$wtu_test_dir/rendered.env" >/dev/null || { echo '[FAIL] missing rendered PAYMENT_PROVIDER_MODE' >&2; exit 1; }

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  compose_resolved="$(
    set -a
    # shellcheck disable=SC1090
    . "$wtu_test_dir/rendered.env"
    set +a
    docker compose -f "$compose" config
  )"
  for expected_line in \
    'BACKEND_PUBLIC_URL: https://panel.example.test' \
    'STOREFRONT_PUBLIC_ORIGIN: https://shop.example.test' \
    'PAYMENT_PROVIDER_MODE: disabled' \
    'STORE_CORS: https://shop.example.test,https://www.shop.example.test' \
    'ADMIN_CORS: https://panel.example.test' \
    'AUTH_CORS: https://shop.example.test,https://www.shop.example.test,https://panel.example.test' \
    'WALLET_ADJUSTMENT_OPERATOR_IDS: usr_fin_1,usr_fin_2' \
    'WALLET_TOP_UP_SEP_MIN_AMOUNT: "50000"' \
    'WALLET_TOP_UP_SEP_MAX_AMOUNT: "2500000"' \
    'WALLET_TOP_UP_SEP_RATE_LIMIT_MAX: "4"' \
    'WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS: "120000"' \
    'WALLET_TOP_UP_SEP_LIVE_ADMISSION: "true"' \
    'WALLET_TOP_UP_SEP_ADMISSION_PAUSED: "false"'; do
    printf '%s\n' "$compose_resolved" | grep -Fq "$expected_line" || {
      echo "[FAIL] compose backend config missing $expected_line" >&2
      exit 1
    }
  done
  for unforwarded_key in 'DB_NAME:' 'ENABLE_API_DOCS:' 'OTP_TTL_SECONDS:' 'STOREFRONT_PAYMENT_RESULT_URL:'; do
    if printf '%s\n' "$compose_resolved" | grep -Fq "$unforwarded_key"; then
      echo "[FAIL] compose unexpectedly forwards $unforwarded_key" >&2
      exit 1
    fi
  done
fi

for bad_wtu in \
  'WALLET_TOP_UP_SEP_MIN_AMOUNT=5000' \
  'WALLET_TOP_UP_SEP_MAX_AMOUNT=2000000000' \
  $'WALLET_TOP_UP_SEP_MIN_AMOUNT=500000\nWALLET_TOP_UP_SEP_MAX_AMOUNT=100000' \
  'WALLET_TOP_UP_SEP_RATE_LIMIT_MAX=0' \
  'WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS=abc' \
  'WALLET_ADJUSTMENT_OPERATOR_IDS=usr_1,,usr_2'; do
  write_wtu_env "$bad_wtu"
  if bad_out="$(node "$runtime_env" "$wtu_test_dir/synth.env" 2>&1)"; then
    echo "[FAIL] invalid wallet SEP runtime config accepted: $bad_wtu" >&2
    exit 1
  fi
  [[ "$bad_out" == *'[BLOCKED]'* ]] || { echo "[FAIL] invalid wallet SEP config did not fail with [BLOCKED]: $bad_out" >&2; exit 1; }
done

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

echo '[PASS] scoped Application preflight contract assertions, including hermetic remote-runner behavior'
