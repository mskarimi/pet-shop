#!/usr/bin/env bash
set -Eeuo pipefail

component="${1:-}"
expected_commit="${2:-}"
case "$component" in backend|cms|storefront) ;; *) echo '[BLOCKED] preflight-only target'; echo 'Required for: Backend, CMS, or Storefront canonical preflight' >&2; exit 1 ;; esac

export COMPOSE_PARALLEL_LIMIT=1
root=/opt/pet-shop-application
repo="$root/repository"
runtime="$root/runtime/.env.runtime"
minio_preflight_image='minio/mc:RELEASE.2025-03-12T17-29-24Z'

block() { echo "[BLOCKED] $1" >&2; exit 1; }
[[ "$expected_commit" =~ ^[0-9a-f]{40}$ ]] || block 'immutable expected Application source commit is invalid'
require_running_preflight_container() {
  local service=$1 target=$2 output match
  local -a preflight_container_matches=()
  output="$(docker ps --filter 'label=com.docker.compose.project=pet-shop' --filter "label=com.docker.compose.service=$service" --format '{{.ID}}')" || block "$target preflight Docker container lookup failed"
  while IFS= read -r match; do
    [[ -n "$match" ]] && preflight_container_matches+=("$match")
  done <<<"$output"
  [[ "${#preflight_container_matches[@]}" -eq 1 && -n "${preflight_container_matches[0]}" ]] || block "$target preflight requires one already-running $service container"
  printf '%s\n' "${preflight_container_matches[0]}"
}
require_preflight_diagnostic_image() {
  docker image inspect "$minio_preflight_image" >/dev/null 2>&1 || block "$component MinIO preflight diagnostic image is not present locally"
  echo "[PASS] $component MinIO preflight diagnostic image is already present"
}
assert_no_local_infrastructure() {
  local service=$1 pattern=$2 port=$3
  ! docker ps -a --format '{{.Names}} {{.Image}}' | grep -Eqi "$pattern" || block "$service container is present on the Application VPS"
  ! docker volume ls --format '{{.Name}}' | grep -Eqi "$pattern" || block "$service volume is present on the Application VPS"
  ! docker network ls --format '{{.Name}}' | grep -Eqi "$pattern" || block "$service network is present on the Application VPS"
  ! ss -lnt | grep -Eq "[:.]$port[[:space:]]" || block "$service listener is present on the Application VPS"
}
is_relevant_application_container() {
  local project=$1 service=$2 name=$3 image=$4
  case "$project:$service" in pet-shop:backend|pet-shop:cms|pet-shop:storefront) return 0 ;; esac
  case "$name" in
    /pet-shop-backend|/pet-shop-backend-*|/pet-shop_backend_*|/pet-shop-cms|/pet-shop-cms-*|/pet-shop_cms_*|/pet-shop-storefront|/pet-shop-storefront-*|/pet-shop_storefront_*) return 0 ;;
  esac
  case "$image" in
    pet-shop-backend|pet-shop-backend:*|pet-shop-backend@*|pet-shop-cms|pet-shop-cms:*|pet-shop-cms@*|pet-shop-storefront|pet-shop-storefront:*|pet-shop-storefront@*) return 0 ;;
  esac
  return 1
}

command -v flock >/dev/null || block flock
[[ -f "$root/deploy.lock" ]] || block 'Application deployment lock is absent for read-only preflight'
exec 9<"$root/deploy.lock"
flock -n 9 || block 'another Application deployment is active'
ps -eo args= | grep -E '[d]ocker compose .*compose\.production\.yml (build|run|up)|[m]igrate-(backend|cms)\.sh' >/dev/null && block 'prior Application deployment work is still active'

if command -v ufw >/dev/null; then sudo ufw status verbose || true; fi
echo '[PASS] UFW inspected; no UFW mutation performed'
docker version >/dev/null 2>&1 || block 'Docker Engine unavailable before Application isolation preflight'
docker compose version >/dev/null 2>&1 || block 'Docker Compose v2 unavailable for preflight-only'
echo '[PASS] Docker Engine and Compose v2 available'
assert_no_local_infrastructure PostgreSQL 'postgres|postgre' 5432
assert_no_local_infrastructure Redis '(^|[^[:alnum:]])redis([^[:alnum:]]|$)' 6379
assert_no_local_infrastructure MinIO '(^|/)minio/minio([:@]|$)|quay\.io/minio/minio([:@]|$)' 9000
! ss -lnt | grep -Eq '[:.]9001[[:space:]]' || block 'MinIO Console listener is present on the Application VPS'
running_container_ids=()
while IFS= read -r running_container_id; do
  [[ -n "$running_container_id" ]] && running_container_ids+=("$running_container_id")
done < <(docker ps --format '{{.ID}}')
if [[ "${#running_container_ids[@]}" -gt 0 ]]; then
  for application_container in "${running_container_ids[@]}"; do
    [[ -n "$application_container" ]] || continue
    container_metadata="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}|{{.Name}}|{{.Config.Image}}|{{range $port, $bindings := .HostConfig.PortBindings}}{{range $bindings}}{{$port}}={{.HostIp}}:{{.HostPort}} {{end}}{{end}}' "$application_container")" || block 'Application Docker port-binding inspection failed'
    IFS='|' read -r container_project container_service container_name container_image container_bindings <<<"$container_metadata"
    is_relevant_application_container "$container_project" "$container_service" "$container_name" "$container_image" || continue
    [[ -z "$container_bindings" ]] || block 'Application service has a host port binding'
  done
fi
echo "[PASS] Docker port bindings inspected for ${#running_container_ids[@]} running containers without exposing mappings"
listener_snapshot="$(ss -lntp)" || block 'Application listener inspection failed'
! grep -Eq '(0\.0\.0\.0|\[::\]|::):((5432|6379|9000|9001))\b' <<<"$listener_snapshot" || block 'sensitive Infrastructure listener has a public binding'
echo '[PASS] Application VPS has no local PostgreSQL, Redis, or MinIO state'

[[ -r "$runtime" ]] || block 'protected Application runtime is absent for read-only preflight'
set -a
. "$runtime"
set +a
routing_ips="$(python3 - <<'PY'
import ipaddress
import os
from urllib.parse import urlsplit
try:
    configured_application = os.environ['APPLICATION_VPS_PRIVATE_IP']
    configured_infra = os.environ['INFRASTRUCTURE_VPS_PRIVATE_IP']
    application = ipaddress.ip_address(configured_application)
    infra = ipaddress.ip_address(configured_infra)
    def rfc1918(address):
        return address.version == 4 and (address.packed[0] == 10 or (address.packed[0] == 172 and 16 <= address.packed[1] <= 31) or (address.packed[0] == 192 and address.packed[1] == 168))
    if not rfc1918(application) or not rfc1918(infra):
        raise ValueError
    redis = urlsplit(os.environ['REDIS_URL'])
    minio = urlsplit(os.environ['MINIO_S3_ENDPOINT'])
    medusa_db = urlsplit(os.environ['MEDUSA_DATABASE_URL'])
    strapi_db = urlsplit(os.environ['STRAPI_DATABASE_URL'])
    if redis.scheme != 'redis' or redis.hostname != configured_infra or redis.port != 6379:
        raise ValueError
    for database in (medusa_db, strapi_db):
        if database.scheme not in ('postgres', 'postgresql') or database.hostname != configured_infra or database.port != 5432:
            raise ValueError
    if minio.scheme != 'http' or minio.hostname != configured_infra or minio.port != 9000:
        raise ValueError
    for key in ('MEDUSA_MINIO_S3_ENDPOINT', 'STRAPI_MINIO_S3_ENDPOINT'):
        raw = os.environ.get(key)
        if raw:
            endpoint = urlsplit(raw)
            if endpoint.scheme != 'http' or endpoint.hostname != configured_infra or endpoint.port != 9000:
                raise ValueError
    print(configured_application, configured_infra)
except Exception:
    raise SystemExit(1)
PY
)" || block 'protected runtime private Infrastructure routing is invalid'
read -r application_private_ip infra_ip <<<"$routing_ips"
ip -4 -o addr show | awk '{print $4}' | cut -d/ -f1 | grep -Fx "$application_private_ip" >/dev/null || block 'configured Application private IP is not assigned'
route_snapshot="$(ip route get "$infra_ip" from "$application_private_ip")" || block 'Infrastructure private route is unavailable'
grep -Eq "(^|[[:space:]])src[[:space:]]${application_private_ip}([[:space:]]|$)" <<<"$route_snapshot" || block 'Infrastructure private route does not use the configured Application private IP'
for port in 5432 9000 6379; do timeout 5 bash -c "</dev/tcp/$infra_ip/$port" >/dev/null || block "Infrastructure private TCP connectivity on port $port"; done
echo '[PASS] Infrastructure PostgreSQL, MinIO, and Redis private TCP connectivity'

[[ -d "$repo/.git" ]] || block 'existing Application source checkout is absent for read-only preflight'
test -z "$(GIT_OPTIONAL_LOCKS=0 git -C "$repo" status --porcelain)" || block 'existing Application source tree is dirty'
git -C "$repo" rev-parse --verify HEAD^{commit} >/dev/null 2>&1 || block 'existing Application source revision is unverifiable'
git -C "$repo" remote get-url origin >/dev/null 2>&1 || block 'existing Application source remote is unverifiable'
! git -C "$repo" remote -v | grep -q '@' || block 'Git credential persisted in existing source remote metadata'
resolved_expected_commit="$(git -C "$repo" rev-parse --verify --end-of-options "${expected_commit}^{commit}" 2>/dev/null)" || block 'expected Application source commit is unavailable in existing checkout'
head_commit="$(git -C "$repo" rev-parse --verify HEAD^{commit} 2>/dev/null)" || block 'existing Application source revision is unverifiable'
[[ "$resolved_expected_commit" == "$expected_commit" && "$head_commit" == "$expected_commit" ]] || block 'existing Application source does not match the expected immutable commit'
echo '[PASS] existing Application source/ref exactly matches the expected immutable commit without update'

available_mem_mb="$(awk '/^MemAvailable:/ {print int($2 / 1024)}' /proc/meminfo)"
[[ -n "$available_mem_mb" ]] || available_mem_mb="$(free -m | awk '/^Mem:/ {print $7}')"
available_disk_mb="$(df -Pm "$root" | awk 'NR==2 {print $4}')"
docker_memory_usage="$(timeout --signal=TERM --kill-after=5s 15s docker stats --no-stream --format '{{.Name}} {{.MemUsage}}')" || block 'Docker resource-usage report unavailable'
[[ -n "$docker_memory_usage" ]] || block 'Docker resource-usage report is empty'
echo "[INFO] Application preflight target: $component"
echo "[INFO] Application preflight available memory: ${available_mem_mb} MiB"
echo "[INFO] Application preflight available disk: ${available_disk_mb} MiB"
echo '[INFO] Application preflight current Docker memory usage:'
printf '%s\n' "$docker_memory_usage"
[[ "$available_mem_mb" -ge 1024 ]] || block 'available memory'
[[ "$available_disk_mb" -ge 8192 ]] || block 'available disk'
echo '[PASS] resource preflight permits sequential source builds'

backend_preflight_container=""
cms_preflight_container=""
case "$component" in
  backend) backend_preflight_container="$(require_running_preflight_container backend Backend)" ;;
  cms) cms_preflight_container="$(require_running_preflight_container cms CMS)" ;;
esac
require_preflight_diagnostic_image

preflight_minio() {
  timeout --signal=TERM --kill-after=5s 30s python3 - <<'PY'
import hashlib
import hmac
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

endpoint = urllib.parse.urlsplit(os.environ['MINIO_S3_ENDPOINT'])
if endpoint.scheme != 'http' or not endpoint.hostname:
    raise SystemExit(20)
region = os.environ.get('MINIO_REGION', 'us-east-1')

class RejectRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        raise urllib.error.HTTPError(request.full_url, code, 'redirect rejected', headers, response)

opener = urllib.request.build_opener(
    urllib.request.ProxyHandler({}),
    RejectRedirects(),
)

def signed_list(access_key, secret_key, bucket):
    now = datetime.now(timezone.utc)
    stamp = now.strftime('%Y%m%dT%H%M%SZ')
    date = now.strftime('%Y%m%d')
    query = 'list-type=2&max-keys=1'
    path = '/' + urllib.parse.quote(bucket, safe='')
    payload_hash = hashlib.sha256(b'').hexdigest()
    host = endpoint.netloc
    headers = f'host:{host}\nx-amz-content-sha256:{payload_hash}\nx-amz-date:{stamp}\n'
    signed_headers = 'host;x-amz-content-sha256;x-amz-date'
    canonical = '\n'.join(('GET', path, query, headers, signed_headers, payload_hash))
    scope = f'{date}/{region}/s3/aws4_request'
    string_to_sign = '\n'.join(('AWS4-HMAC-SHA256', stamp, scope, hashlib.sha256(canonical.encode()).hexdigest()))
    key = ('AWS4' + secret_key).encode()
    for value in (date, region, 's3', 'aws4_request'):
        key = hmac.new(key, value.encode(), hashlib.sha256).digest()
    signature = hmac.new(key, string_to_sign.encode(), hashlib.sha256).hexdigest()
    request = urllib.request.Request(
        urllib.parse.urlunsplit((endpoint.scheme, endpoint.netloc, path, query, '')),
        headers={
            'Host': host,
            'x-amz-content-sha256': payload_hash,
            'x-amz-date': stamp,
            'Authorization': f'AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={signed_headers}, Signature={signature}',
        },
    )
    try:
        with opener.open(request, timeout=10) as response:
            return response.status, response.read(4096)
    except urllib.error.HTTPError as error:
        return error.code, error.read(4096)
    except Exception:
        return 0, b''

medusa = (os.environ['MEDUSA_MINIO_ACCESS_KEY'], os.environ['MEDUSA_MINIO_SECRET_KEY'])
strapi = (os.environ['STRAPI_MINIO_ACCESS_KEY'], os.environ['STRAPI_MINIO_SECRET_KEY'])
medusa_bucket = os.environ['MINIO_MEDUSA_BUCKET']
strapi_bucket = os.environ['MINIO_STRAPI_BUCKET']
for credentials, bucket, exit_code in ((medusa, medusa_bucket, 21), (strapi, strapi_bucket, 22)):
    status, _ = signed_list(*credentials, bucket)
    if status != 200:
        raise SystemExit(exit_code)
for credentials, bucket, exit_code in ((medusa, strapi_bucket, 23), (strapi, medusa_bucket, 24)):
    status, body = signed_list(*credentials, bucket)
    if status != 403 or b'AccessDenied' not in body:
        raise SystemExit(exit_code)
PY
}
preflight_minio || case "$?" in
  21) block 'Medusa MinIO own-bucket access failure' ;;
  22) block 'Strapi MinIO own-bucket access failure' ;;
  23) block 'Medusa cross-bucket denial validation failed' ;;
  24) block 'Strapi cross-bucket denial validation failed' ;;
  124|137) block 'MinIO read-only validation timed out' ;;
  *) block 'MinIO read-only validation failed' ;;
esac
echo '[PASS] MinIO application identities have intended bucket-only access'

case "$component" in
  backend)
    for required in 'redisUrl: process.env.REDIS_URL' '@medusajs/medusa/event-bus-redis' '@medusajs/medusa/workflow-engine-redis' '@medusajs/medusa/locking' '@medusajs/locking-postgres'; do
      grep -Fq "$required" "$repo/apps/backend/medusa-config.ts" || block 'Medusa production Redis/Event/Workflow/Locking configuration is incomplete'
    done
    timeout --signal=TERM --kill-after=5s 15s docker exec -e REDIS_URL "$backend_preflight_container" node -e 'const eventModule=require.resolve("@medusajs/medusa/event-bus-redis",{paths:["/workspace/apps/backend"]}); const Redis=require(require.resolve("ioredis",{paths:[eventModule]})); const client=new Redis(process.env.REDIS_URL,{connectTimeout:10000,maxRetriesPerRequest:1}); client.ping().then(reply=>{if(reply!=="PONG")throw new Error("unexpected reply"); return client.quit()}).catch(()=>process.exit(1))' >/dev/null 2>&1 || block 'authenticated Infrastructure Redis validation failed'
    echo '[PASS] Backend protected runtime inputs and authenticated Infrastructure Redis/Event/Workflow/Locking validation completed'
    ;;
  cms)
    timeout --signal=TERM --kill-after=5s 15s docker exec -e STRAPI_DATABASE_URL "$cms_preflight_container" node -e 'const {Client}=require("pg"); const client=new Client({connectionString:process.env.STRAPI_DATABASE_URL,connectionTimeoutMillis:10000}); client.connect().then(()=>client.query("SELECT 1")).then(()=>client.end()).catch(()=>process.exit(1))' >/dev/null 2>&1 || block 'authenticated Infrastructure PostgreSQL validation failed'
    echo '[PASS] CMS protected runtime inputs and authenticated Infrastructure PostgreSQL validation completed'
    ;;
  storefront) echo '[PASS] Storefront protected runtime inputs validation completed' ;;
esac

echo "[PASS] $component canonical read-only preflight completed"
exit 0
