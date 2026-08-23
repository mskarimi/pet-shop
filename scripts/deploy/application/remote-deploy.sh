#!/usr/bin/env bash
set -Eeuo pipefail
component="${1:-full}"
mode="${2:-}"
expected_commit="${3:-}"
case "$component" in full|backend|storefront|cms) ;; *) echo '[BLOCKED] deployment component'; exit 1 ;; esac
case "$mode" in '') ;; --preflight-only) case "$component" in backend|cms|storefront) ;; *) echo '[BLOCKED] preflight-only target'; echo 'Required for: Backend, CMS, or Storefront canonical preflight' >&2; exit 1 ;; esac ;; *) echo '[BLOCKED] deployment mode'; echo 'Required for: omit mode or use backend, cms, or storefront --preflight-only' >&2; exit 1 ;; esac
export COMPOSE_PARALLEL_LIMIT=1
root=/opt/pet-shop-application
stage="$root/staging"
repo="$root/repository"
runtime="$root/runtime/.env.runtime"
git_remote_helper="$stage/git-remote.py"
if [[ "$mode" == --preflight-only ]]; then
  exec "$repo/scripts/deploy/application/remote-preflight.sh" "$component" "$expected_commit"
fi
control="$stage/input-control"
key_file=""
minio_preflight_container=""
minio_preflight_log=""
minio_preflight_cleanup_attempted=false
minio_preflight_run_status=""
minio_preflight_image='minio/mc:RELEASE.2025-03-12T17-29-24Z'
previous_runtime_release=""
previous_backend_tag=""
previous_backend_migration_tag=""
previous_cms_tag=""
previous_storefront_tag=""
pre_deploy_backend_tag=""
pre_deploy_cms_tag=""
pre_deploy_storefront_tag=""
backend_preflight_container=""
cms_preflight_container=""
existing_publishable_key=""
existing_publishable_key_count=0
staged_publishable_key_count=0
getenv() { python3 "$stage/dotenv.py" --file "$control" --get "$1"; }
lookup_exact_minio_preflight_container() {
  local output status
  set +e
  output="$(docker container ls -a --filter "name=^/$minio_preflight_container$" --format '{{.ID}}' 2>&1)"
  status=$?
  set -e
  if [[ "$status" -ne 0 ]]; then
    echo "[BLOCKED] MinIO exact-container lookup failed (exit $status): ${output:0:240}" >&2
    return 2
  fi
  mapfile -t minio_preflight_matches <<<"$output"
  if [[ -z "$output" ]]; then return 1; fi
  if [[ "${#minio_preflight_matches[@]}" -ne 1 || -z "${minio_preflight_matches[0]}" ]]; then
    echo '[BLOCKED] MinIO exact-container lookup is ambiguous' >&2
    return 2
  fi
  minio_preflight_container_id="${minio_preflight_matches[0]}"
  return 0
}
cleanup_minio_preflight() {
  [[ -n "$minio_preflight_container" ]] || return 0
  if [[ "$minio_preflight_cleanup_attempted" == true ]]; then
    echo '[BLOCKED] MinIO cleanup provenance is ambiguous (duplicate cleanup attempt)' >&2
    return 1
  fi
  minio_preflight_cleanup_attempted=true
  local inspect_output inspect_status cleanup_output cleanup_status lookup_status
  set +e
  lookup_exact_minio_preflight_container
  lookup_status=$?
  set -e
  if [[ "$lookup_status" -eq 1 ]]; then
    [[ "$minio_preflight_run_status" == 0 ]] && echo '[PASS] utility container creation, execution, and exit completed'
    minio_preflight_container=""
    echo '[PASS] utility cleanup disposition: absent as expected from --rm'
    echo '[PASS] post-cleanup exact utility container absence'
    return 0
  fi
  [[ "$lookup_status" -eq 0 ]] || return 1
  set +e
  inspect_output="$(docker inspect --format '{{.Name}} {{.State.Running}} {{index .Config.Labels "com.petshop.lifecycle"}} {{index .Config.Labels "com.petshop.preflight-name"}}' "$minio_preflight_container_id" 2>&1)"
  inspect_status=$?
  set -e
  [[ "$inspect_status" -eq 0 ]] || { echo "[BLOCKED] MinIO exact-container inspect failed (exit $inspect_status): ${inspect_output:0:240}" >&2; return 1; }
  [[ "$inspect_output" == "/$minio_preflight_container false minio-preflight $minio_preflight_container" ]] || { echo "[BLOCKED] MinIO exact container is running or provenance does not match (id $minio_preflight_container_id)" >&2; return 1; }
  [[ "$minio_preflight_run_status" == 0 ]] && echo '[PASS] utility container creation, execution, and exit completed'
  echo "[INFO] exceptional stale task container cleanup requested: YES (id $minio_preflight_container_id)"
  set +e
  cleanup_output="$(timeout --signal=TERM --kill-after=5s 15s docker rm "$minio_preflight_container_id" 2>&1)"
  cleanup_status=$?
  set -e
  if [[ "$cleanup_status" -ne 0 ]]; then
    echo "[BLOCKED] MinIO exact cleanup command failed (exit $cleanup_status): ${cleanup_output:0:240}" >&2
    return 1
  fi
  set +e
  lookup_exact_minio_preflight_container
  lookup_status=$?
  set -e
  [[ "$lookup_status" -eq 1 ]] || { echo '[BLOCKED] MinIO post-cleanup exact-container absence check failed' >&2; return 1; }
  minio_preflight_container=""
  echo '[PASS] exceptional stale task container disposition: removed'
  echo '[PASS] post-cleanup exact utility container absence'
}
cleanup() { [[ "$minio_preflight_cleanup_attempted" == true ]] || cleanup_minio_preflight || true; rm -f "$control" "$stage/runtime" "${key_file:-}" "${minio_preflight_log:-}"; }
trap cleanup EXIT
safe_minio_diagnostic() {
  MINIO_PREFLIGHT_LOG="$minio_preflight_log" python3 - <<'PY'
import os
import re

path = os.environ["MINIO_PREFLIGHT_LOG"]
with open(path, encoding="utf-8", errors="replace") as source:
    text = source.read()[-8192:]
for key in ("MEDUSA_MINIO_ACCESS_KEY", "MEDUSA_MINIO_SECRET_KEY", "STRAPI_MINIO_ACCESS_KEY", "STRAPI_MINIO_SECRET_KEY"):
    value = os.environ.get(key)
    if value:
        text = text.replace(value, "[REDACTED]")
text = re.sub(r"(?i)(authorization|credential|signature|secret|token)([=:][^\s,;]+)", r"\1=[REDACTED]", text)
print(" ".join(text.split()))
PY
}
require_preflight_diagnostic_image() {
  local image=$1 target=$2
  docker image inspect "$image" >/dev/null 2>&1 || {
    echo "[BLOCKED] $target preflight diagnostic image is not present locally"
    echo 'Required for: bounded read-only preflight without an implicit Docker image pull' >&2
    exit 1
  }
  echo "[PASS] $target preflight diagnostic image is already present"
}
require_running_preflight_container() {
  local service=$1 target=$2 output
  output="$(docker ps --filter 'label=com.docker.compose.project=pet-shop' --filter "label=com.docker.compose.service=$service" --format '{{.ID}}')" || {
    echo "[BLOCKED] $target preflight Docker container lookup failed" >&2
    echo 'Required for: a verified already-running Application service container' >&2
    exit 1
  }
  mapfile -t preflight_container_matches <<<"$output"
  [[ "${#preflight_container_matches[@]}" -eq 1 && -n "${preflight_container_matches[0]}" ]] || {
    echo "[BLOCKED] $target preflight requires one already-running $service container" >&2
    echo 'Required for: bounded read-only target diagnostic without a Docker image pull or new container' >&2
    exit 1
  }
  printf '%s\n' "${preflight_container_matches[0]}"
}
chmod 0600 "$control"
command -v flock >/dev/null || { echo '[BLOCKED] flock'; echo 'Required for: one canonical deployment process at a time' >&2; exit 1; }
exec 9>"$root/deploy.lock"
flock -n 9 || { echo '[BLOCKED] another Application deployment is active'; echo 'Required for: one canonical deployment process at a time' >&2; exit 1; }
ps -eo args= | grep -E '[d]ocker compose .*compose\.production\.yml (build|run|up)|[m]igrate-(backend|cms)\.sh' >/dev/null && {
  echo '[BLOCKED] prior Application deployment work is still active'
  echo 'Required for: no overlap with an orphaned build, migration, bootstrap, seed, or Compose operation' >&2
  exit 1
}

git_failure() {
  local output_file=$1
  if grep -Eqi 'authentication failed|repository not found|could not read Username|terminal prompts disabled|access denied' "$output_file"; then
    echo '[BLOCKED] Deployment repository authentication failed' >&2
  elif grep -Eqi 'could not resolve|failed to connect|connection timed out|network is unreachable|SSL certificate problem' "$output_file"; then
    echo '[BLOCKED] VPS deployment repository connectivity failed' >&2
  else
    echo '[BLOCKED] Deployment repository clone/fetch failed' >&2
  fi
  rm -f "$output_file"
  exit 1
}
canonicalize_deployment_origin() {
  python3 "$git_remote_helper" --sanitize "$1" 2>/dev/null
}
verify_persisted_origin() {
  local url_output push_output url status
  set +e
  url_output="$(git -C "$repo" config --get-all remote.origin.url 2>/dev/null)"
  status=$?
  set -e
  [[ "$status" -eq 0 && -n "$url_output" ]] || { echo '[BLOCKED] persisted Application origin metadata is unverifiable' >&2; exit 1; }
  while IFS= read -r url; do
    python3 "$git_remote_helper" --validate "$url" >/dev/null 2>&1 || { echo '[BLOCKED] persisted Application origin metadata is not credential-free canonical repository URL' >&2; exit 1; }
  done <<<"$url_output"
  set +e
  push_output="$(git -C "$repo" config --get-all remote.origin.pushurl 2>/dev/null)"
  status=$?
  set -e
  if [[ "$status" -eq 0 ]]; then
    while IFS= read -r url; do
      python3 "$git_remote_helper" --validate "$url" >/dev/null 2>&1 || { echo '[BLOCKED] persisted Application origin push metadata is not credential-free canonical repository URL' >&2; exit 1; }
    done <<<"$push_output"
    echo '[BLOCKED] persisted Application origin push metadata is not canonical' >&2
    exit 1
  fi
  [[ "$status" -eq 1 ]] || { echo '[BLOCKED] persisted Application origin push metadata is unverifiable' >&2; exit 1; }
}
persist_canonical_origin() {
  local canonical_origin=$1 status
  git -C "$repo" config --replace-all remote.origin.url "$canonical_origin" >/dev/null 2>&1 || { echo '[BLOCKED] persisted Application origin metadata cannot be updated' >&2; exit 1; }
  set +e
  git -C "$repo" config --unset-all remote.origin.pushurl >/dev/null 2>&1
  status=$?
  set -e
  [[ "$status" -eq 0 || "$status" -eq 5 ]] || { echo '[BLOCKED] persisted Application origin push metadata cannot be removed' >&2; exit 1; }
  verify_persisted_origin
}

if command -v ufw >/dev/null; then sudo ufw status verbose || true; fi
echo '[PASS] UFW inspected; no UFW mutation performed'
docker version >/dev/null 2>&1 || { echo '[BLOCKED] Docker Engine unavailable before Application isolation preflight'; exit 1; }
assert_no_local_infrastructure() {
  local service=$1 pattern=$2 port=$3
  ! docker ps -a --format '{{.Names}} {{.Image}}' | grep -Eqi "$pattern" || { echo "[BLOCKED] $service container is present on the Application VPS"; exit 1; }
  ! docker volume ls --format '{{.Name}}' | grep -Eqi "$pattern" || { echo "[BLOCKED] $service volume is present on the Application VPS"; exit 1; }
  ! docker network ls --format '{{.Name}}' | grep -Eqi "$pattern" || { echo "[BLOCKED] $service network is present on the Application VPS"; exit 1; }
  ! ss -lnt | grep -Eq "[:.]$port[[:space:]]" || { echo "[BLOCKED] $service listener is present on the Application VPS"; exit 1; }
}
# The Application VPS is deliberately application-only.  Do this before any
# dependency probe or Compose work, so a future local fallback cannot pass
# preflight by accident.
assert_no_local_infrastructure PostgreSQL 'postgres|postgre' 5432
assert_no_local_infrastructure Redis '(^|[^[:alnum:]])redis([^[:alnum:]]|$)' 6379
# `minio/mc` is a short-lived client used for remote-bucket verification; it
# is not a local object-storage server. Match server images only.
assert_no_local_infrastructure MinIO '(^|/)minio/minio([:@]|$)|quay\.io/minio/minio([:@]|$)' 9000
! ss -lnt | grep -Eq '[:.]9001[[:space:]]' || { echo '[BLOCKED] MinIO Console listener is present on the Application VPS'; exit 1; }
echo '[PASS] Application VPS has no local PostgreSQL, Redis, or MinIO state'
ip -4 -o addr show | awk '{print $4}' | cut -d/ -f1 | grep -Fx "$(getenv APPLICATION_VPS_PRIVATE_IP)" >/dev/null || { echo '[BLOCKED] Application private IP is not assigned'; exit 1; }
infra_ip="$(getenv INFRASTRUCTURE_VPS_PRIVATE_IP)"
ip route get "$infra_ip" >/dev/null || { echo '[BLOCKED] Infrastructure private route is unavailable'; exit 1; }
for port in 5432 9000 6379; do timeout 5 bash -c "</dev/tcp/$infra_ip/$port" >/dev/null || { echo "[BLOCKED] Infrastructure private TCP $infra_ip:$port"; exit 1; }; done
echo '[PASS] Infrastructure PostgreSQL, MinIO, and Redis private TCP connectivity'
ensure_docker() {
  if command -v docker >/dev/null && docker version >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then return; fi
  . /etc/os-release
  case "${ID:-}" in ubuntu|debian) ;; *) echo '[BLOCKED] compatible Docker Engine and Compose v2'; echo 'Required for: Application container deployment on this OS' >&2; exit 1 ;; esac
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq docker.io docker-compose-v2
  systemctl enable --now docker
  command -v docker >/dev/null && docker version >/dev/null && docker compose version >/dev/null || { echo '[BLOCKED] compatible Docker Engine and Compose v2'; exit 1; }
}
if [[ "$mode" == --preflight-only ]]; then
  docker compose version >/dev/null 2>&1 || {
    echo '[BLOCKED] Docker Compose v2 unavailable for preflight-only'
    echo 'Required for: read-only Application preflight without Docker installation or service activation' >&2
    exit 1
  }
else
  ensure_docker
fi
echo '[PASS] Docker Engine and Compose v2 available'
if [[ "$mode" == --preflight-only ]]; then
  require_preflight_diagnostic_image "$minio_preflight_image" "$component MinIO"
  case "$component" in
    backend) backend_preflight_container="$(require_running_preflight_container backend Backend)" ;;
    cms) cms_preflight_container="$(require_running_preflight_container cms CMS)" ;;
  esac
fi

ref="$(getenv DEPLOYMENT_GIT_REF 2>/dev/null || getenv DEPLOYMENT_GIT_COMMIT 2>/dev/null || getenv DEPLOYMENT_GIT_BRANCH 2>/dev/null || true)"
[[ -n "$ref" ]] || { echo '[BLOCKED] DEPLOYMENT_GIT_BRANCH/REF/COMMIT'; echo 'Required for: deterministic Application source selection'; exit 1; }
git_url="$(getenv DEPLOYMENT_GIT_REPOSITORY)"
canonical_origin="$(canonicalize_deployment_origin "$git_url")" || { echo '[BLOCKED] DEPLOYMENT_GIT_REPOSITORY'; echo 'Required for: a supported HTTPS or configured SSH deployment repository URL' >&2; exit 1; }
if [[ -d "$repo/.git" ]]; then
  if ! git -C "$repo" diff --quiet || ! git -C "$repo" diff --cached --quiet; then
    test -z "$(find "$repo" -mindepth 1 -maxdepth 1 ! -name .git -print -quit)" || { echo '[BLOCKED] deployment-managed checkout has local changes'; exit 1; }
  fi
  branch="$(git -C "$repo" branch --show-current)"
  configured_branch="$(getenv DEPLOYMENT_GIT_BRANCH 2>/dev/null || true)"
  [[ -n "$configured_branch" ]] || { echo '[BLOCKED] DEPLOYMENT_GIT_BRANCH'; echo 'Required for: safe update of an existing operator-managed checkout' >&2; exit 1; }
  [[ "$branch" == "$configured_branch" ]] || { echo '[BLOCKED] existing checkout branch differs from DEPLOYMENT_GIT_BRANCH'; exit 1; }
  persist_canonical_origin "$canonical_origin"
  git_error="$(mktemp)"; chmod 0600 "$git_error"
  git -C "$repo" -c remote.origin.url="$git_url" fetch --prune origin >/dev/null 2>"$git_error" || git_failure "$git_error"
  git -C "$repo" merge --ff-only "origin/$configured_branch" >/dev/null 2>"$git_error" || git_failure "$git_error"
  rm -f "$git_error"
  verify_persisted_origin
else
  [[ ! -e "$repo" ]] || { echo '[BLOCKED] repository path exists but is not a Git checkout'; exit 1; }
  git_error="$(mktemp)"; chmod 0600 "$git_error"
  git clone --no-checkout "$git_url" "$repo" >/dev/null 2>"$git_error" || git_failure "$git_error"
  persist_canonical_origin "$canonical_origin"
  git_error="$(mktemp)"; chmod 0600 "$git_error"
  git -C "$repo" -c remote.origin.url="$git_url" fetch --prune origin "$ref" >/dev/null 2>"$git_error" || git_failure "$git_error"
  verify_persisted_origin
fi
if [[ -n "${configured_branch:-}" ]]; then
  echo '[PASS] existing Application repository origin canonicalized and source fast-forwarded'
else
  git -C "$repo" checkout --detach FETCH_HEAD >/dev/null
  echo '[PASS] deployment repository authenticated and credential-free remote verified'
fi

install -d -m 0700 "$root/runtime" "$root/logs"
previous_runtime_release="$(awk -F= '$1 == "IMAGE_TAG" { value=$2; gsub(/^\047|\047$/, "", value); print value; exit }' "$runtime" 2>/dev/null || true)"
runtime_tag() { awk -F= -v key="$1" '$1 == key { value=$2; gsub(/^\047|\047$/, "", value); print value; exit }' "$runtime" 2>/dev/null || true; }
previous_backend_tag="$(runtime_tag BACKEND_IMAGE_TAG)"; [[ -n "$previous_backend_tag" ]] || previous_backend_tag="$previous_runtime_release"
previous_backend_migration_tag="$(runtime_tag BACKEND_MIGRATION_IMAGE_TAG)"; [[ -n "$previous_backend_migration_tag" ]] || previous_backend_migration_tag="$previous_runtime_release"
previous_cms_tag="$(runtime_tag CMS_IMAGE_TAG)"; [[ -n "$previous_cms_tag" ]] || previous_cms_tag="$previous_runtime_release"
previous_storefront_tag="$(runtime_tag STOREFRONT_IMAGE_TAG)"; [[ -n "$previous_storefront_tag" ]] || previous_storefront_tag="$previous_runtime_release"
existing_publishable_key="$(awk -F= '$1 == "NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY" { value=$2; gsub(/^\047|\047$/, "", value); print value; exit }' "$runtime" 2>/dev/null || true)"
existing_publishable_key_count="$(awk -F= '$1 == "NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY" { count++ } END { print count + 0 }' "$runtime" 2>/dev/null || true)"
[[ "$existing_publishable_key_count" -le 1 ]] || { echo '[BLOCKED] duplicate protected Storefront publishable API key'; exit 1; }
if [[ -n "$existing_publishable_key" ]]; then
  [[ "$existing_publishable_key" =~ ^pk_[A-Za-z0-9]+$ ]] || { echo '[BLOCKED] existing Storefront publishable API key'; exit 1; }
  staged_publishable_key="$(awk -F= '$1 == "NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY" { value=$2; gsub(/^\047|\047$/, "", value); print value; exit }' "$stage/runtime" 2>/dev/null || true)"
  staged_publishable_key_count="$(awk -F= '$1 == "NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY" { count++ } END { print count + 0 }' "$stage/runtime" 2>/dev/null || true)"
  [[ "$staged_publishable_key_count" -le 1 ]] || { echo '[BLOCKED] duplicate staged Storefront publishable API key'; exit 1; }
  if grep -q '^NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=' "$stage/runtime"; then
    [[ "$staged_publishable_key" =~ ^pk_[A-Za-z0-9]+$ ]] || { echo '[BLOCKED] staged Storefront publishable API key'; exit 1; }
  else
    printf "NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY='%s'\n" "$existing_publishable_key" >>"$stage/runtime"
  fi
fi
sed -i '/^IMAGE_TAG=/d' "$stage/runtime"
printf "IMAGE_TAG='source-%s'\n" "$(git -C "$repo" rev-parse --short=12 HEAD)" >>"$stage/runtime"
current_source_tag="$(awk -F= '$1 == "IMAGE_TAG" { value=$2; gsub(/^\047|\047$/, "", value); print value; exit }' "$stage/runtime")"
case "$component" in
  full) backend_tag="$current_source_tag"; backend_migration_tag="$current_source_tag"; cms_tag="$current_source_tag"; storefront_tag="$current_source_tag" ;;
  backend) backend_tag="$current_source_tag"; backend_migration_tag="$current_source_tag"; cms_tag="$previous_cms_tag"; storefront_tag="$previous_storefront_tag" ;;
  cms) backend_tag="$previous_backend_tag"; backend_migration_tag="$previous_backend_migration_tag"; cms_tag="$current_source_tag"; storefront_tag="$previous_storefront_tag" ;;
  storefront) backend_tag="$previous_backend_tag"; backend_migration_tag="$previous_backend_migration_tag"; cms_tag="$previous_cms_tag"; storefront_tag="$current_source_tag" ;;
esac
for assignment in "BACKEND_IMAGE_TAG=$backend_tag" "BACKEND_MIGRATION_IMAGE_TAG=$backend_migration_tag" "CMS_IMAGE_TAG=$cms_tag" "STOREFRONT_IMAGE_TAG=$storefront_tag"; do
  key="${assignment%%=*}"; value="${assignment#*=}"
  sed -i "/^${key}=/d" "$stage/runtime"
  printf "%s='%s'\n" "$key" "$value" >>"$stage/runtime"
done
chmod 0600 "$stage/runtime"
set -a
. "$stage/runtime"
set +a
install -d -m 0755 "$ACME_WEBROOT" "$SSL_CERTIFICATE_HOST_DIR"
if [[ -f "$SSL_CERTIFICATE_HOST_DIR/live/$PUBLIC_DOMAIN/fullchain.pem" && -f "$SSL_CERTIFICATE_HOST_DIR/live/$PUBLIC_DOMAIN/privkey.pem" ]]; then
  sed -i "s/^NGINX_PHASE=.*/NGINX_PHASE='production'/" "$stage/runtime"
  NGINX_PHASE=production
else
  echo '[PASS] No existing certificate found; using HTTP bootstrap Nginx'
fi
minio_preflight_container="pet-shop-minio-preflight-$$"
minio_preflight_log="$(mktemp "$root/logs/minio-preflight.XXXXXX")"
chmod 0600 "$minio_preflight_log"
minio_preflight_pull_options=()
if [[ "$mode" == --preflight-only ]]; then
  minio_preflight_pull_options+=(--pull=never)
fi
set +e
timeout --signal=TERM --kill-after=5s 30s docker run "${minio_preflight_pull_options[@]}" --rm --name "$minio_preflight_container" --label com.petshop.lifecycle=minio-preflight --label "com.petshop.preflight-name=$minio_preflight_container" --entrypoint /bin/sh \
  -e MINIO_S3_ENDPOINT -e MEDUSA_MINIO_ACCESS_KEY -e MEDUSA_MINIO_SECRET_KEY -e STRAPI_MINIO_ACCESS_KEY -e STRAPI_MINIO_SECRET_KEY -e MINIO_MEDUSA_BUCKET -e MINIO_STRAPI_BUCKET \
  "$minio_preflight_image" -ec '
    if mc alias set medusa "$MINIO_S3_ENDPOINT" "$MEDUSA_MINIO_ACCESS_KEY" "$MEDUSA_MINIO_SECRET_KEY" >/dev/null; then :; else exit 21; fi
    if mc alias set strapi "$MINIO_S3_ENDPOINT" "$STRAPI_MINIO_ACCESS_KEY" "$STRAPI_MINIO_SECRET_KEY" >/dev/null; then :; else exit 22; fi
    if mc ls "medusa/$MINIO_MEDUSA_BUCKET" >/dev/null; then :; else exit 31; fi
    if mc ls "strapi/$MINIO_STRAPI_BUCKET" >/dev/null; then :; else exit 32; fi

    classify_cross_bucket_denial() {
      cross_alias=$1
      cross_bucket=$2
      allowed_exit=$3
      unrecognized_exit=$4
      cross_output="/tmp/${cross_alias}-cross-bucket.out"
      if mc ls "$cross_alias/$cross_bucket" >"$cross_output" 2>&1; then
        cross_status=0
      else
        cross_status=$?
      fi
      if [ "$cross_status" -eq 0 ]; then
        rm -f "$cross_output"
        exit "$allowed_exit"
      fi
      access_denied=false
      while IFS= read -r cross_line; do
        case "$cross_line" in *"Access Denied."*) access_denied=true; break ;; esac
      done <"$cross_output"
      if [ "$access_denied" = true ]; then
        rm -f "$cross_output"
        return 0
      fi
      printf "[mc %s cross-bucket stderr]\\n" "$cross_alias"
      cat "$cross_output"
      rm -f "$cross_output"
      exit "$unrecognized_exit"
    }
    classify_cross_bucket_denial medusa "$MINIO_STRAPI_BUCKET" 41 43
    classify_cross_bucket_denial strapi "$MINIO_MEDUSA_BUCKET" 42 44
  ' >"$minio_preflight_log" 2>&1
minio_preflight_status=$?
minio_preflight_run_status=$minio_preflight_status
set -e
if [[ "$minio_preflight_status" -ne 0 ]]; then
  case "$minio_preflight_status" in
    124|137) echo "[BLOCKED] MinIO timeout (bounded utility lifecycle; exit $minio_preflight_status)" ;;
    125) echo "[BLOCKED] MinIO container creation failure (exit $minio_preflight_status)" ;;
    21) echo '[BLOCKED] Medusa MinIO authentication failure' ;;
    22) echo '[BLOCKED] Strapi MinIO authentication failure' ;;
    31) echo '[BLOCKED] Medusa MinIO own-bucket access failure' ;;
    32) echo '[BLOCKED] Strapi MinIO own-bucket access failure' ;;
    41) echo '[BLOCKED] Medusa unexpected cross-bucket access' ;;
    42) echo '[BLOCKED] Strapi unexpected cross-bucket access' ;;
    43) echo '[BLOCKED] Medusa cross-bucket denial was not an AccessDenied policy result' ;;
    44) echo '[BLOCKED] Strapi cross-bucket denial was not an AccessDenied policy result' ;;
    *) echo "[BLOCKED] MinIO utility wrapper/exit-code failure (exit $minio_preflight_status)" ;;
  esac
  echo "[INFO] pinned mc diagnostic: $(safe_minio_diagnostic)"
  cleanup_minio_preflight || true
  exit "$minio_preflight_status"
fi
rm -f "$minio_preflight_log"
cleanup_minio_preflight || { echo '[BLOCKED] MinIO application bucket cleanup failed' >&2; exit 1; }
echo '[PASS] Medusa authentication'
echo '[PASS] Medusa own bucket'
echo '[PASS] Strapi authentication'
echo '[PASS] Strapi own bucket'
echo '[PASS] Medusa cross-bucket isolation (authorization denied as expected)'
echo '[PASS] Strapi cross-bucket isolation (authorization denied as expected)'
unset MEDUSA_MINIO_ACCESS_KEY MEDUSA_MINIO_SECRET_KEY STRAPI_MINIO_ACCESS_KEY STRAPI_MINIO_SECRET_KEY
echo '[PASS] MinIO application identities have intended bucket-only access'
if [[ "$mode" == --preflight-only && "$component" == cms ]]; then
  echo '[PASS] CMS Strapi MinIO connectivity and bucket isolation validation completed'
fi
cd "$repo"
source "$repo/scripts/deploy/application/remote/release-state.sh"

# Capture the live release before runtime activation/reconciliation. Runtime
# dotenv values can describe a staged scoped deployment and are not proof of
# the image a service is currently running.
pre_deploy_backend_tag="$(release_state_live_service_tag backend "${BACKEND_IMAGE:-pet-shop-backend}" 2>/dev/null || true)"
pre_deploy_cms_tag="$(release_state_live_service_tag cms "${CMS_IMAGE:-pet-shop-cms}" 2>/dev/null || true)"
pre_deploy_storefront_tag="$(release_state_live_service_tag storefront "${STOREFRONT_IMAGE:-pet-shop-storefront}" 2>/dev/null || true)"
available_mem_mb="$(awk '/^MemAvailable:/ {print int($2 / 1024)}' /proc/meminfo)"
[[ -n "$available_mem_mb" ]] || available_mem_mb="$(free -m | awk '/^Mem:/ {print $7}')"
available_disk_mb="$(df -Pm "$root" | awk 'NR==2 {print $4}')"
echo "[INFO] Application preflight target: $component"
echo "[INFO] Application preflight available memory: ${available_mem_mb} MiB"
echo "[INFO] Application preflight available disk: ${available_disk_mb} MiB"
echo '[INFO] Application preflight current Docker memory usage:'
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' || true
[[ "$available_mem_mb" -ge 1024 ]] || { echo '[BLOCKED] available memory'; echo 'Required for: sequential production image build (minimum 1024 MiB available)' >&2; exit 1; }
[[ "$available_disk_mb" -ge 8192 ]] || { echo '[BLOCKED] available disk'; echo 'Required for: sequential production image build (minimum 8192 MiB available)' >&2; exit 1; }
echo '[PASS] resource preflight permits sequential source builds'
preflight_backend_redis() {
  [[ -n "${REDIS_URL:-}" ]] || { echo '[BLOCKED] REDIS_URL'; echo 'Required for: authenticated private Medusa Redis connection' >&2; exit 1; }
  for required in 'redisUrl: process.env.REDIS_URL' '@medusajs/medusa/event-bus-redis' '@medusajs/medusa/workflow-engine-redis' '@medusajs/medusa/locking' '@medusajs/locking-postgres'; do
    grep -Fq "$required" "$repo/apps/backend/medusa-config.ts" || { echo '[BLOCKED] Medusa production Redis/Event/Workflow/Locking configuration is incomplete'; exit 1; }
  done
  [[ -n "$backend_preflight_container" ]] || { echo '[BLOCKED] Backend preflight diagnostic container was not admitted'; exit 1; }
  timeout --signal=TERM --kill-after=5s 15s docker exec -e REDIS_URL "$backend_preflight_container" node -e 'const eventModule=require.resolve("@medusajs/medusa/event-bus-redis",{paths:["/workspace/apps/backend"]}); const Redis=require(require.resolve("ioredis",{paths:[eventModule]})); const client=new Redis(process.env.REDIS_URL,{connectTimeout:10000,maxRetriesPerRequest:1}); client.ping().then(reply=>{if(reply!=="PONG")throw new Error("unexpected reply"); return client.quit()}).catch(()=>process.exit(1))' >/dev/null 2>&1 || { echo '[BLOCKED] authenticated Infrastructure Redis validation failed'; exit 1; }
  echo '[PASS] Backend protected runtime inputs and authenticated Infrastructure Redis/Event/Workflow/Locking validation completed'
}
preflight_cms_postgresql() {
  [[ -n "${STRAPI_DATABASE_URL:-}" ]] || { echo '[BLOCKED] STRAPI_DATABASE_URL'; echo 'Required for: private Strapi PostgreSQL connection' >&2; exit 1; }
  [[ -n "$cms_preflight_container" ]] || { echo '[BLOCKED] CMS preflight diagnostic container was not admitted'; exit 1; }
  DATABASE_URL="$STRAPI_DATABASE_URL" timeout --signal=TERM --kill-after=5s 15s docker exec -e DATABASE_URL "$cms_preflight_container" node -e 'const {Client}=require("pg"); const client=new Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:10000}); client.connect().then(()=>client.query("SELECT 1")).then(()=>client.end()).catch(()=>process.exit(1))' >/dev/null 2>&1 || { echo '[BLOCKED] authenticated Infrastructure PostgreSQL validation failed'; exit 1; }
  echo '[PASS] CMS protected runtime inputs and authenticated Infrastructure PostgreSQL validation completed'
}
if [[ "$mode" == --preflight-only ]]; then
  case "$component" in
    backend) preflight_backend_redis ;;
    cms) preflight_cms_postgresql ;;
    storefront) echo '[PASS] Storefront protected runtime inputs validation completed' ;;
  esac
  echo "[PASS] $component canonical preflight-only completed before runtime activation, build, migration, bootstrap, seed, reconciliation, health check, or release-state mutation"
  exit 0
fi
install -m 0600 "$stage/runtime" "$runtime"

compose() { docker compose --env-file "$runtime" -f compose.production.yml "$@"; }
compose_logged() {
  local step=$1
  shift
  local log="$root/logs/${step}.log"
  install -m 0600 /dev/null "$log"
  if ! compose "$@" >"$log" 2>&1; then
    echo "[BLOCKED] ${step}"
    echo "Required for: sequential Application deployment; inspect the protected remote log $log" >&2
    return 1
  fi
  echo "[PASS] ${step}"
}
run_logged() {
  local step=$1
  shift
  local log="$root/logs/${step}.log"
  install -m 0600 /dev/null "$log"
  if ! "$@" >"$log" 2>&1; then
    echo "[BLOCKED] ${step}"
    echo "Required for: sequential Application deployment; inspect the protected remote log $log" >&2
    return 1
  fi
  echo "[PASS] ${step}"
}
assert_real_medusa_redis() {
  [[ -n "${REDIS_URL:-}" ]] || { echo '[BLOCKED] REDIS_URL'; echo 'Required for: authenticated private Medusa Redis connection' >&2; exit 1; }
  # The production image intentionally prunes standalone development
  # dependencies. Resolve ioredis through the installed Medusa Redis Event
  # module instead of assuming it is hoisted at the application root.
  compose run --rm --no-deps -T backend-migration node -e 'const eventModule=require.resolve("@medusajs/medusa/event-bus-redis",{paths:["/workspace/apps/backend"]}); const Redis=require(require.resolve("ioredis",{paths:[eventModule]})); const client=new Redis(process.env.REDIS_URL,{connectTimeout:10000,maxRetriesPerRequest:1}); client.ping().then(reply=>{if(reply!=="PONG")throw new Error("unexpected reply"); return client.quit()}).catch(()=>process.exit(1))' >/dev/null 2>&1 || { echo '[BLOCKED] authenticated Infrastructure Redis validation failed'; exit 1; }
  compose run --rm --no-deps -T backend-migration sh -ec 'for required in "redisUrl: process.env.REDIS_URL" "@medusajs/medusa/event-bus-redis" "@medusajs/medusa/workflow-engine-redis" "@medusajs/medusa/locking" "@medusajs/locking-postgres"; do grep -Fq "$required" /workspace/apps/backend/medusa-config.ts || exit 1; done' || { echo '[BLOCKED] Medusa production Redis/Event/Workflow/Locking configuration is incomplete'; exit 1; }
}
bootstrap_publishable_key() {
  key_file="$(mktemp "$root/runtime/.publishable-key.XXXXXX")"
  chmod 0666 "$key_file"
  local bootstrap_error
  bootstrap_error="$(mktemp)"
  chmod 0600 "$bootstrap_error"
  if ! compose run --rm --no-deps -T -v "$key_file:/run/deployment-publishable-key" -e DEPLOYMENT_PUBLISHABLE_KEY_FILE=/run/deployment-publishable-key backend-migration pnpm medusa exec /workspace/apps/backend/.medusa/server/src/deployment/bootstrap-storefront-publishable-key.js >"$bootstrap_error" 2>&1; then
    if grep -Fq 'exactly one store with a default sales channel is required' "$bootstrap_error" || grep -Fq 'the default sales channel is missing or disabled' "$bootstrap_error"; then
      echo '[BLOCKED] Medusa Store/default Sales Channel'
      echo 'Required for: idempotent Storefront Publishable API Key bootstrap' >&2
    else
      echo '[BLOCKED] Medusa Storefront publishable-key bootstrap failed' >&2
    fi
    rm -f "$bootstrap_error"
    exit 1
  fi
  rm -f "$bootstrap_error"
  publishable_key="$(<"$key_file")"
  [[ "$publishable_key" =~ ^pk_[A-Za-z0-9]+$ ]] || { echo '[BLOCKED] Medusa Storefront publishable-key bootstrap did not return a valid key'; exit 1; }
  runtime_with_publishable_key="$(mktemp "$root/runtime/.runtime.XXXXXX")"
  chmod 0600 "$runtime_with_publishable_key"
  awk -F= '$1 != "NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY" { print }' "$runtime" >"$runtime_with_publishable_key"
  printf "NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY='%s'\n" "$publishable_key" >>"$runtime_with_publishable_key"
  mv -f "$runtime_with_publishable_key" "$runtime"
  rm -f "$key_file"
  key_file=""
  unset publishable_key
}

if [[ "$component" == full || "$component" == backend ]]; then
  compose_logged backend-migration-build build backend-migration
  assert_real_medusa_redis
  echo '[PASS] authenticated Infrastructure Redis and Medusa Redis configuration validation completed'
  run_logged backend-migration env PETSHOP_RUNTIME_ENV_FILE="$runtime" ./scripts/deploy/application/remote/migrate-backend.sh
  echo '[PASS] Medusa migration completed with private PostgreSQL authentication'
  bootstrap_publishable_key
fi
if [[ "$component" == full || "$component" == backend ]]; then
  compose_logged backend-build build backend
  compose_logged backend-reconcile up -d --wait --no-deps backend
fi
if [[ "$component" == full || "$component" == cms ]]; then
  compose_logged cms-build build cms
  run_logged cms-migration env PETSHOP_RUNTIME_ENV_FILE="$runtime" ./scripts/deploy/application/remote/migrate-cms.sh
  echo '[PASS] Strapi migration/bootstrap completed with private PostgreSQL authentication'
  compose_logged cms-reconcile up -d --wait --no-deps cms
fi
if [[ "$component" == full || "$component" == storefront ]]; then
  [[ -n "${NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY:-}" ]] || { echo '[BLOCKED] Storefront publishable API key'; echo 'Required for: existing protected runtime key or a full/backend bootstrap deployment' >&2; exit 1; }
  compose_logged storefront-build build storefront
  compose_logged storefront-reconcile up -d --wait --no-deps storefront
fi
if [[ "$component" == full ]]; then
  compose_logged nginx-bootstrap-reconcile up -d --wait --no-deps nginx
fi
if [[ "$component" != full ]]; then
  PETSHOP_RUNTIME_ENV_FILE="$runtime" ./scripts/deploy/application/remote/health-check.sh
else
  PETSHOP_RUNTIME_ENV_FILE="$runtime" PETSHOP_SKIP_PUBLIC_EDGE=true ./scripts/deploy/application/remote/health-check.sh
fi
if [[ "$component" == full && "$NGINX_PHASE" == bootstrap ]]; then
  expected_ip="$(getenv APPLICATION_VPS_PUBLIC_IP)"
  for hostname in "$PUBLIC_DOMAIN" "$WWW_DOMAIN" "$PANEL_DOMAIN" "$CMS_DOMAIN"; do
    getent ahostsv4 "$hostname" | awk '{print $1}' | sort -u | grep -Fx "$expected_ip" >/dev/null || { echo "[BLOCKED] DNS $hostname"; echo 'Required for: public HTTP ACME validation' >&2; exit 1; }
  done
  email="$(getenv LETSENCRYPT_EMAIL 2>/dev/null || true)"
  [[ -n "$email" ]] || { echo '[BLOCKED] LETSENCRYPT_EMAIL'; echo 'Required for: first TLS certificate issuance' >&2; exit 1; }
  docker run --rm -v "$ACME_WEBROOT:/var/www/certbot" -v "$SSL_CERTIFICATE_HOST_DIR:/etc/letsencrypt" certbot/certbot:latest certonly --webroot --non-interactive --agree-tos --email "$email" -w /var/www/certbot -d "$PUBLIC_DOMAIN" -d "$WWW_DOMAIN" -d "$PANEL_DOMAIN" -d "$CMS_DOMAIN" >/dev/null 2>&1 || { echo '[BLOCKED] TLS certificate issuance failed'; exit 1; }
  [[ -f "$SSL_CERTIFICATE_HOST_DIR/live/$PUBLIC_DOMAIN/fullchain.pem" && -f "$SSL_CERTIFICATE_HOST_DIR/live/$PUBLIC_DOMAIN/privkey.pem" ]] || { echo '[BLOCKED] TLS certificate files were not created'; exit 1; }
  sed -i "s/^NGINX_PHASE=.*/NGINX_PHASE='production'/" "$runtime"
  NGINX_PHASE=production
  compose_logged nginx-production-reconcile up -d --wait --no-deps --force-recreate nginx
fi
if [[ "$component" == full ]]; then PETSHOP_RUNTIME_ENV_FILE="$runtime" ./scripts/deploy/application/remote/health-check.sh; fi
record_successful_releases() {
  local record="$root/runtime/successful-release.env" temp service key current previous tag prior_live repository
  local backend_live cms_live storefront_live migration_live
  backend_live="$(release_state_live_service_tag backend "${BACKEND_IMAGE:-pet-shop-backend}")" || { echo '[BLOCKED] successful Backend runtime release provenance' >&2; exit 1; }
  cms_live="$(release_state_live_service_tag cms "${CMS_IMAGE:-pet-shop-cms}")" || { echo '[BLOCKED] successful CMS runtime release provenance' >&2; exit 1; }
  storefront_live="$(release_state_live_service_tag storefront "${STOREFRONT_IMAGE:-pet-shop-storefront}")" || { echo '[BLOCKED] successful Storefront runtime release provenance' >&2; exit 1; }
  migration_live="$backend_live"
  docker image inspect "${BACKEND_MIGRATION_IMAGE:-pet-shop-backend-migration}:$migration_live" >/dev/null 2>&1 || { echo '[BLOCKED] successful Backend migration runtime release provenance' >&2; exit 1; }
  temp="$(mktemp "$root/runtime/.successful-release.XXXXXX")"
  chmod 0600 "$temp"
  for service in BACKEND BACKEND_MIGRATION CMS STOREFRONT; do
    key="${service}_CURRENT_RELEASE"
    current="$(awk -F= -v key="$key" '$1 == key { print $2; exit }' "$record" 2>/dev/null || awk -F= '$1 == "CURRENT_RELEASE" { print $2; exit }' "$record" 2>/dev/null || true)"
    previous="$(awk -F= -v key="${service}_PREVIOUS_RELEASE" '$1 == key { print $2; exit }' "$record" 2>/dev/null || true)"
    case "$service" in
      BACKEND) tag="$backend_live"; prior_live="$pre_deploy_backend_tag"; repository="${BACKEND_IMAGE:-pet-shop-backend}" ;;
      BACKEND_MIGRATION) tag="$migration_live"; prior_live="$pre_deploy_backend_tag"; repository="${BACKEND_MIGRATION_IMAGE:-pet-shop-backend-migration}" ;;
      CMS) tag="$cms_live"; prior_live="$pre_deploy_cms_tag"; repository="${CMS_IMAGE:-pet-shop-cms}" ;;
      STOREFRONT) tag="$storefront_live"; prior_live="$pre_deploy_storefront_tag"; repository="${STOREFRONT_IMAGE:-pet-shop-storefront}" ;;
    esac
    [[ "$tag" =~ ^source-[0-9a-f]{12}$ ]] || { echo '[BLOCKED] successful service release image tag format' >&2; rm -f "$temp"; exit 1; }
    if [[ "$prior_live" =~ ^source-[0-9a-f]{12}$ && "$prior_live" != "$tag" ]] && docker image inspect "$repository:$prior_live" >/dev/null 2>&1; then
      previous="$prior_live"
    elif [[ "$current" == "$tag" && "$previous" =~ ^source-[0-9a-f]{12}$ && "$previous" != "$tag" ]] && docker image inspect "$repository:$previous" >/dev/null 2>&1; then
      : # unchanged service: preserve its already-proven rollback image
    else
      previous=""
    fi
    if [[ -n "$previous" ]]; then rollback_state=available; else rollback_state=none; fi
    printf '%s_CURRENT_RELEASE=%s\n%s_PREVIOUS_RELEASE=%s\n%s_ROLLBACK_STATE=%s\n' "$service" "$tag" "$service" "$previous" "$service" "$rollback_state" >>"$temp"
  done
  mv -f "$temp" "$record"; chmod 0600 "$record"
  echo '[PASS] successful per-service release retention record updated'
}
docker ps --format '{{.Names}} {{.Ports}}'
ss -lntp
for service in backend storefront cms; do
  container="$(compose ps -q "$service")"
  [[ -n "$container" ]] || { echo "[BLOCKED] $service container is missing"; exit 1; }
  ! docker inspect --format '{{range $port, $bindings := .HostConfig.PortBindings}}{{range $bindings}}{{$port}}={{.HostIp}}:{{.HostPort}} {{end}}{{end}}' "$container" | grep -Eq '=(0\.0\.0\.0|::|[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+):' || { echo "[BLOCKED] $service has a host port binding"; exit 1; }
done
assert_no_local_infrastructure PostgreSQL 'postgres|postgre' 5432
assert_no_local_infrastructure Redis '(^|[^[:alnum:]])redis([^[:alnum:]]|$)' 6379
assert_no_local_infrastructure MinIO '(^|/)minio/minio([:@]|$)|quay\.io/minio/minio([:@]|$)' 9000
! ss -lnt | grep -Eq '[:.]9001[[:space:]]' || { echo '[BLOCKED] MinIO Console listener is present on the Application VPS'; exit 1; }
! ss -lnt | grep -E ':(6379)\b' >/dev/null || { echo '[BLOCKED] Redis listener is present on the Application VPS'; exit 1; }
record_successful_releases
echo '[PASS] Application stack converged with private Infrastructure Redis and without local Redis or public application container ports'
