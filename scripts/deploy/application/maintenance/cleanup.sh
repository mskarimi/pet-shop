#!/usr/bin/env bash
set -Eeuo pipefail
source "${PETSHOP_CLEANUP_COMMON_FILE:-$(dirname "$0")/../remote/common.sh}"

readonly RELEASE_RECORD_FILE="${PETSHOP_RELEASE_RECORD_FILE:-/opt/pet-shop-application/runtime/successful-release.env}"
readonly DEPLOY_LOCK_FILE="${PETSHOP_DEPLOY_LOCK_FILE:-$(dirname "$ROOT_DIR")/deploy.lock}"
declare -A SERVICE_REPOSITORIES=()
declare -A PLANNED_CONTAINERS=()

# This list is deliberately literal.  --image-history is a narrowly-scoped
# retention mode: it never considers dangling images, build cache, or images
# outside these application image families.
readonly -a IMAGE_HISTORY_REPOSITORIES=(
  pet-shop-backend
  pet-shop-backend-migration
  pet-shop-cms
  pet-shop-storefront
)

declare -A HISTORY_IMAGE_CREATED=()
declare -A HISTORY_IMAGE_CREATED_EPOCH=()
declare -A HISTORY_IMAGE_TAGS=()
declare -A HISTORY_IMAGE_REFERENCES=()
declare -A HISTORY_IMAGE_NON_TARGET=()
declare -A HISTORY_IMAGE_FALLBACK=()
declare -A HISTORY_REPOSITORY_BLOCKED=()
declare -A HISTORY_ALIAS_IMAGE=()
declare -A HISTORY_ALIAS_CREATED=()
declare -A HISTORY_IMAGE_DECISION=()
declare -A HISTORY_IMAGE_REASON=()
declare -A HISTORY_DELETE_CANDIDATES=()

is_source_tag() {
  [[ "$1" =~ ^source-[0-9a-f]{12}$ ]]
}

is_application_repository() {
  local repository
  for repository in "${APPLICATION_REPOSITORIES[@]}"; do
    [[ "$repository" == "$1" ]] && return 0
  done
  return 1
}

is_history_repository() {
  local repository
  for repository in "${IMAGE_HISTORY_REPOSITORIES[@]}"; do
    [[ "$repository" == "$1" ]] && return 0
  done
  return 1
}

is_history_source_tag() {
  # Docker tags cannot contain whitespace.  Do not encode a release format
  # here: the mode intentionally covers every source-* application tag.
  [[ "$1" == source-* && "$1" != 'source-' ]]
}

history_reset_inventory() {
  HISTORY_IMAGE_CREATED=(); HISTORY_IMAGE_CREATED_EPOCH=(); HISTORY_IMAGE_TAGS=()
  HISTORY_IMAGE_REFERENCES=(); HISTORY_IMAGE_NON_TARGET=(); HISTORY_IMAGE_FALLBACK=()
  HISTORY_REPOSITORY_BLOCKED=(); HISTORY_ALIAS_IMAGE=(); HISTORY_ALIAS_CREATED=()
  HISTORY_IMAGE_DECISION=()
  HISTORY_IMAGE_REASON=(); HISTORY_DELETE_CANDIDATES=()
}

history_block() {
  echo "[BLOCKED] $*" >&2
  return 1
}

history_acquire_lock() {
  command -v flock >/dev/null || history_block 'flock cleanup lock unavailable'
  exec 9>"$DEPLOY_LOCK_FILE"
  flock -n 9 || history_block 'another Application deployment is active'
}

history_snapshot_container_references() {
  local container_ids container_id image_id
  container_ids="$(docker ps -aq)" || history_block 'unable to list all Docker containers'
  while IFS= read -r container_id; do
    [[ -n "$container_id" ]] || continue
    image_id="$(docker inspect --format '{{.Image}}' "$container_id")" || {
      history_block "unable to resolve immutable image ID for container $container_id"; return 1;
    }
    [[ "$image_id" =~ ^sha256:[0-9a-f]{64}$ ]] || { history_block 'incomplete container image-reference inventory'; return 1; }
    HISTORY_IMAGE_REFERENCES["$image_id"]+="${HISTORY_IMAGE_REFERENCES[$image_id]:+$'\n'}$container_id"
  done <<<"$container_ids"
}

history_created_epoch() {
  # Ubuntu production supplies GNU date.  A failed parse is intentionally not
  # guessed: its repository is blocked below.
  date -d "$1" +%s 2>/dev/null
}

history_add_image_alias() {
  local repository=$1 tag=$2 listed_id=$3 image_id created created_epoch alias
  alias="$repository:$tag"
  image_id="$(docker image inspect --format '{{.Id}}' "$listed_id")" || {
    history_block "unable to resolve $alias to an immutable image ID"; return 1;
  }
  [[ "$image_id" =~ ^sha256:[0-9a-f]{64}$ ]] || {
    history_block "invalid immutable image ID for $alias"; return 1;
  }
  [[ "$image_id" == "$listed_id" ]] || {
    history_block "inconsistent immutable image ID for $alias"; return 1;
  }
  created="$(docker image inspect --format '{{.Created}}' "$image_id")" || {
    history_block "unable to inspect creation time for $alias"; return 1;
  }
  created_epoch="$(history_created_epoch "$created" || true)"
  HISTORY_IMAGE_CREATED["$image_id"]="$created"
  HISTORY_IMAGE_CREATED_EPOCH["$image_id"]="$created_epoch"
  HISTORY_IMAGE_TAGS["$image_id"]+="${HISTORY_IMAGE_TAGS[$image_id]:+$'\n'}$alias"
  HISTORY_ALIAS_IMAGE["$alias"]="$image_id"
  HISTORY_ALIAS_CREATED["$alias"]="$created"
  if ! is_history_repository "$repository" || ! is_history_source_tag "$tag"; then
    HISTORY_IMAGE_NON_TARGET["$image_id"]=1
  fi
}

history_snapshot_images() {
  local repository tag listed_id image_rows image_row
  local image_row_pattern=$'^[^\t]+\t[^\t]+\tsha256:[0-9a-f]{64}$'
  image_rows="$(docker image ls --no-trunc --format '{{.Repository}}\t{{.Tag}}\t{{.ID}}')" || { history_block 'incomplete Docker image inventory'; return 1; }
  # A successful empty inventory is valid (and therefore a safe no-op).
  [[ -z "$image_rows" ]] && return 0
  while IFS= read -r image_row; do
    [[ "$image_row" =~ $image_row_pattern ]] || { history_block 'incomplete Docker image inventory'; return 1; }
    IFS=$'\t' read -r repository tag listed_id <<<"$image_row"
    # <none> and every unrelated image are outside this mode.  We retain them
    # implicitly by never selecting their IDs.
    [[ "$repository" != '<none>' && "$tag" != '<none>' ]] || continue
    history_add_image_alias "$repository" "$tag" "$listed_id" || return 1
  done <<<"$image_rows"
}

history_select_fallbacks() {
  local repository alias image_id epoch newest='' blocked=false
  for repository in "${IMAGE_HISTORY_REPOSITORIES[@]}"; do
    newest=''; blocked=false
    for alias in "${!HISTORY_ALIAS_IMAGE[@]}"; do
      [[ "${alias%%:*}" == "$repository" ]] || continue
      is_history_source_tag "${alias#*:}" || continue
      image_id="${HISTORY_ALIAS_IMAGE[$alias]}"
      [[ -z "${HISTORY_IMAGE_REFERENCES[$image_id]:-}" ]] || continue
      epoch="${HISTORY_IMAGE_CREATED_EPOCH[$image_id]:-}"
      if [[ -z "$epoch" ]]; then
        HISTORY_REPOSITORY_BLOCKED["$repository"]=1; blocked=true
        continue
      fi
      if [[ -z "$newest" || "$epoch" -gt "$newest" ]]; then newest="$epoch"; fi
    done
    [[ "$blocked" == true ]] && continue
    [[ -n "$newest" ]] || continue
    for alias in "${!HISTORY_ALIAS_IMAGE[@]}"; do
      [[ "${alias%%:*}" == "$repository" ]] || continue
      is_history_source_tag "${alias#*:}" || continue
      image_id="${HISTORY_ALIAS_IMAGE[$alias]}"
      [[ -z "${HISTORY_IMAGE_REFERENCES[$image_id]:-}" ]] || continue
      [[ "${HISTORY_IMAGE_CREATED_EPOCH[$image_id]}" == "$newest" ]] && HISTORY_IMAGE_FALLBACK["$image_id"]=1
    done
  done
}

history_decide_images() {
  local image_id tags repository tag has_blocked
  for image_id in "${!HISTORY_IMAGE_TAGS[@]}"; do
    tags="${HISTORY_IMAGE_TAGS[$image_id]}"; has_blocked=false
    while IFS= read -r tag; do
      repository="${tag%%:*}"
      [[ -n "${HISTORY_REPOSITORY_BLOCKED[$repository]:-}" ]] && has_blocked=true
    done <<<"$tags"
    if [[ -n "${HISTORY_IMAGE_REFERENCES[$image_id]:-}" ]]; then
      HISTORY_IMAGE_DECISION["$image_id"]=KEEP_CONTAINER_REFERENCE; HISTORY_IMAGE_REASON["$image_id"]='referenced by an existing running or stopped container'
    elif [[ -n "${HISTORY_IMAGE_NON_TARGET[$image_id]:-}" ]]; then
      HISTORY_IMAGE_DECISION["$image_id"]=KEEP_NON_TARGET_TAG; HISTORY_IMAGE_REASON["$image_id"]='has an alias outside target source-* history'
    elif [[ -n "${HISTORY_IMAGE_FALLBACK[$image_id]:-}" ]]; then
      HISTORY_IMAGE_DECISION["$image_id"]=KEEP_HISTORICAL_FALLBACK; HISTORY_IMAGE_REASON["$image_id"]='newest unreferenced source-* creation generation'
    elif [[ "$has_blocked" == true ]]; then
      HISTORY_IMAGE_DECISION["$image_id"]=BLOCKED_REPOSITORY; HISTORY_IMAGE_REASON["$image_id"]='repository has an unparseable creation timestamp'
    else
      HISTORY_IMAGE_DECISION["$image_id"]=DELETE_OBSOLETE_HISTORY; HISTORY_IMAGE_REASON["$image_id"]='older unreferenced source-* history'; HISTORY_DELETE_CANDIDATES["$image_id"]=1
    fi
  done
}

history_build_inventory() {
  history_reset_inventory
  # Enumerate aliases first, then take the container snapshot that actually
  # drives the decision.  On apply this is repeated immediately before every
  # exact-ID removal, so a container created during alias enumeration is still
  # protected by the final reference snapshot.
  history_snapshot_images || return 1
  history_snapshot_container_references || return 1
  history_select_fallbacks
  history_decide_images
}

history_print_preview() {
  local repository alias image_id refs decision reason bytes total_bytes=0 delete_bytes=0 size_unknown=false
  echo 'REPOSITORY|TAG|IMAGE_ID|CREATED_AT|CONTAINER_REFERENCES|GLOBAL_DECISION|REASON'
  for repository in "${IMAGE_HISTORY_REPOSITORIES[@]}"; do
    for alias in "${!HISTORY_ALIAS_IMAGE[@]}"; do
      [[ "${alias%%:*}" == "$repository" ]] || continue
      image_id="${HISTORY_ALIAS_IMAGE[$alias]}"; refs="${HISTORY_IMAGE_REFERENCES[$image_id]:--}"
      decision="${HISTORY_IMAGE_DECISION[$image_id]}"; reason="${HISTORY_IMAGE_REASON[$image_id]}"
      printf '%s|%s|%s|%s|%s|%s|%s\n' "$repository" "${alias#*:}" "$image_id" "${HISTORY_ALIAS_CREATED[$alias]}" "${refs//$'\n'/,}" "$decision" "$reason"
    done
    echo "SUMMARY $repository: Referenced=$(history_count_repository "$repository" KEEP_CONTAINER_REFERENCE) Historical_fallback=$(history_count_repository "$repository" KEEP_HISTORICAL_FALLBACK) Delete_candidates=$(history_count_repository "$repository" DELETE_OBSOLETE_HISTORY) Blocked=${HISTORY_REPOSITORY_BLOCKED[$repository]:-0}"
  done
  for image_id in "${!HISTORY_IMAGE_TAGS[@]}"; do
    bytes="$(docker image inspect --format '{{.Size}}' "$image_id" 2>/dev/null || true)"
    if [[ ! "$bytes" =~ ^[0-9]+$ ]]; then size_unknown=true; continue; fi
    total_bytes=$((total_bytes + bytes))
    [[ "${HISTORY_IMAGE_DECISION[$image_id]}" == DELETE_OBSOLETE_HISTORY ]] && delete_bytes=$((delete_bytes + bytes))
  done
  [[ "$size_unknown" == true ]] && delete_bytes=UNKNOWN
  echo "GLOBAL Unique_image_IDs=${#HISTORY_IMAGE_TAGS[@]} Protected=$((${#HISTORY_IMAGE_TAGS[@]} - ${#HISTORY_DELETE_CANDIDATES[@]})) Delete_candidates=${#HISTORY_DELETE_CANDIDATES[@]} Estimated_reclaimable_logical_bytes=$delete_bytes Total_logical_image_bytes=$total_bytes"
  echo 'NOTE: estimated logical image size can exceed actual reclaimed disk space because Docker layers may be shared.'
}

history_count_repository() {
  local repository=$1 decision=$2 alias image_id count=0
  for alias in "${!HISTORY_ALIAS_IMAGE[@]}"; do
    [[ "${alias%%:*}" == "$repository" ]] || continue
    image_id="${HISTORY_ALIAS_IMAGE[$alias]}"
    [[ "${HISTORY_IMAGE_DECISION[$image_id]}" == "$decision" ]] && ((count += 1))
  done
  printf '%s' "$count"
}

clean_image_history() {
  local apply=${1:-false} image_id before_decision
  history_acquire_lock || exit 1
  history_build_inventory || exit 1
  history_print_preview
  [[ "$apply" == true ]] || return 0
  for image_id in "${!HISTORY_DELETE_CANDIDATES[@]}"; do
    # Full recomputation immediately before each exact-ID removal closes the
    # preview/apply race for container refs, tags, and creation timestamps.
    history_build_inventory || { echo "SKIP_CHANGED_STATE $image_id: unable to revalidate" >&2; continue; }
    before_decision="${HISTORY_IMAGE_DECISION[$image_id]:-MISSING}"
    if [[ "$before_decision" != DELETE_OBSOLETE_HISTORY ]]; then
      echo "SKIP_CHANGED_STATE $image_id: $before_decision"
      continue
    fi
    if docker image rm "$image_id"; then
      echo "REMOVED $image_id"
    else
      echo "SKIP_CHANGED_STATE $image_id: Docker refused exact non-force removal" >&2
    fi
  done
}

recorded_release() {
  local service=$1 generation=$2 key value
  [[ -r "$RELEASE_RECORD_FILE" ]] || return 1
  key="${service}_${generation}_RELEASE"
  value="$(awk -F= -v key="$key" '$1 == key { print $2; exit }' "$RELEASE_RECORD_FILE")"
  # One-time compatibility for the pre-target-aware coherent record. It is
  # intentionally read-only; the next successful target rollout rewrites it.
  if [[ -z "$value" ]]; then
    value="$(awk -F= -v key="${generation}_RELEASE" '$1 == key { print $2; exit }' "$RELEASE_RECORD_FILE")"
  fi
  is_source_tag "$value" || return 1
  printf '%s\n' "$value"
}

recorded_rollback_state() {
  local service=$1 value
  [[ -r "$RELEASE_RECORD_FILE" ]] || return 1
  value="$(awk -F= -v key="${service}_ROLLBACK_STATE" '$1 == key { print $2; exit }' "$RELEASE_RECORD_FILE")"
  [[ "$value" == available || "$value" == none || "$value" == uncertain ]] || return 1
  printf '%s\n' "$value"
}

image_is_container_referenced() {
  local image_id=$1 container_id container_image container_ids
  container_ids="$(docker ps -aq)" || return 2
  while IFS= read -r container_id; do
    [[ -n "$container_id" ]] || continue
    [[ -z "${PLANNED_CONTAINERS[$container_id]:-}" ]] || continue
    container_image="$(docker inspect --format '{{.Image}}' "$container_id")" || return 2
    [[ "$container_image" == "$image_id" ]] && return 0
  done <<<"$container_ids"
  return 1
}

lock_image_retention() {
  local processes
  command -v flock >/dev/null || { echo '[BLOCKED] flock cleanup lock' >&2; exit 1; }
  exec 9>"$DEPLOY_LOCK_FILE"
  flock -n 9 || { echo '[BLOCKED] active Application deployment lock' >&2; exit 1; }
  processes="$(ps -eo args=)" || { echo '[BLOCKED] unable to inspect active deployment work' >&2; exit 1; }
  if grep -Eq '([d]ocker compose|[d]ocker-compose).*compose\.production\.yml .*\b(build|run|up)\b|[d]ocker(-buildx| buildx) build|[m]igrate-(backend|cms)\.sh' <<<"$processes"; then
    echo '[BLOCKED] active Application build or Compose work' >&2
    exit 1
  fi
}

clean_image_retention() {
  local apply=${1:-false} combined=${2:-false}
  local service repository current rollback rollback_state tag image_id observed_id ref
  local dotenv inventory configured default_tag aliases candidate
  local -A configured_tags=()
  require_environment
  command -v python3 >/dev/null || { echo '[BLOCKED] python3 dotenv reader' >&2; exit 1; }
  dotenv="$ROOT_DIR/scripts/deploy/shared/dotenv.py"
  python3 "$dotenv" --file "$ENV_FILE" >/dev/null
  SERVICE_REPOSITORIES=(
    [BACKEND]="$(python3 "$dotenv" --file "$ENV_FILE" --get BACKEND_IMAGE --allow-empty 2>/dev/null || printf '%s' pet-shop-backend)"
    [BACKEND_MIGRATION]="$(python3 "$dotenv" --file "$ENV_FILE" --get BACKEND_MIGRATION_IMAGE --allow-empty 2>/dev/null || printf '%s' pet-shop-backend-migration)"
    [CMS]="$(python3 "$dotenv" --file "$ENV_FILE" --get CMS_IMAGE --allow-empty 2>/dev/null || printf '%s' pet-shop-cms)"
    [STOREFRONT]="$(python3 "$dotenv" --file "$ENV_FILE" --get STOREFRONT_IMAGE --allow-empty 2>/dev/null || printf '%s' pet-shop-storefront)"
  )
  default_tag="$(python3 "$dotenv" --file "$ENV_FILE" --get IMAGE_TAG --allow-empty 2>/dev/null || true)"
  for service in BACKEND BACKEND_MIGRATION CMS STOREFRONT; do
    configured="$(python3 "$dotenv" --file "$ENV_FILE" --get "${service}_IMAGE_TAG" --allow-empty 2>/dev/null || true)"
    configured_tags[$service]="${configured:-$default_tag}"
    repository="${SERVICE_REPOSITORIES[$service]}"
    current="$(recorded_release "$service" CURRENT 2>/dev/null || true)"
    rollback="$(recorded_release "$service" PREVIOUS 2>/dev/null || true)"
    rollback_state="$(recorded_rollback_state "$service" 2>/dev/null || true)"
    [[ -n "$current" && -n "$rollback_state" ]] || { echo "[BLOCKED] $service current/rollback release provenance" >&2; exit 1; }
    if [[ "$rollback_state" == available ]]; then
      [[ -n "$rollback" && "$current" != "$rollback" ]] || { echo "[BLOCKED] $service current/rollback release provenance" >&2; exit 1; }
      docker image inspect "$repository:$current" "$repository:$rollback" >/dev/null 2>&1 || { echo "[BLOCKED] $service retained image provenance" >&2; exit 1; }
    else
      [[ "$combined" == true ]] || { echo "[BLOCKED] $service has no proven rollback image" >&2; exit 1; }
      [[ -z "$rollback" ]] || { echo "[BLOCKED] $service current/rollback release provenance" >&2; exit 1; }
      docker image inspect "$repository:$current" >/dev/null 2>&1 || { echo "[BLOCKED] $service retained image provenance" >&2; exit 1; }
    fi
    printf '%s current=%s rollback=%s\n' "$service" "$current" "${rollback:--}"
  done
  inventory="$(docker image ls --no-trunc --format '{{.Repository}} {{.Tag}} {{.ID}}')"
  while read -r repository tag image_id; do
    service=""
    for candidate in BACKEND BACKEND_MIGRATION CMS STOREFRONT; do [[ "${SERVICE_REPOSITORIES[$candidate]}" == "$repository" ]] && service="$candidate"; done
    [[ -n "$service" ]] || continue
    is_source_tag "$tag" || continue
    current="$(recorded_release "$service" CURRENT)"; rollback="$(recorded_release "$service" PREVIOUS 2>/dev/null || true)"
    rollback_state="$(recorded_rollback_state "$service")"
    [[ "$tag" == "$current" || "$tag" == "$rollback" || "$tag" == "${configured_tags[$service]}" ]] && continue
    ref="$repository:$tag"
    observed_id="$(docker image inspect --format '{{.Id}}' "$ref")" || {
      echo "[BLOCKED] unable to resolve $ref to an exact image ID" >&2
      exit 1
    }
    if [[ ! "$image_id" =~ ^sha256:[0-9a-f]{64}$ || "$observed_id" != "$image_id" ]]; then
      echo "[BLOCKED] image changed during inventory: $ref" >&2
      exit 1
    fi
    aliases="$(docker image inspect --format '{{range .RepoTags}}{{println .}}{{end}}' "$image_id")" || return 1
    if [[ "$aliases" != "$ref" ]]; then
      printf 'KEEP %s (%s): image has other tags\n' "$ref" "$image_id"
      continue
    fi
    if image_is_container_referenced "$image_id"; then
      printf 'KEEP %s (%s): referenced by a container\n' "$ref" "$image_id"
      continue
    elif [[ $? -eq 2 ]]; then
      echo "[BLOCKED] unable to inspect all container references for $ref" >&2
      exit 1
    fi
    if [[ "$rollback_state" != available ]]; then
      printf 'KEEP %s (%s): no proven rollback image for this family\n' "$ref" "$image_id"
      continue
    fi
    if [[ "$apply" != true ]]; then
      printf 'SAFE_DELETE %s (%s)\n' "$ref" "$image_id"
      continue
    fi
    docker image rm --no-prune "$image_id" || {
      echo "[BLOCKED] Docker retained $ref; no force removal attempted" >&2
      exit 1
    }
    printf 'REMOVED %s (%s)\n' "$ref" "$image_id"
  done <<<"$inventory"
}

container_cleanup_metadata() {
  docker inspect --format '{{.Id}}|{{.Name}}|{{.State.Status}}|{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.oneoff"}}|{{index .Config.Labels "com.docker.compose.service"}}' "$1"
}

clean_unused_resources() {
  local apply=$1 ids id metadata full_id name status project oneoff service
  lock_image_retention
  ids="$(docker ps -aq)"
  for id in $ids; do
    metadata="$(container_cleanup_metadata "$id")"
    IFS='|' read -r full_id name status project oneoff service <<<"$metadata"
    [[ "$status" == exited && "$project" == pet-shop && "$oneoff" == [Tt]rue ]] || continue
    case "$service" in backend-migration|cms) ;; *) continue ;; esac
    [[ "$full_id" =~ ^[0-9a-f]{64}$ ]] || { echo '[BLOCKED] invalid container ID' >&2; return 1; }
    PLANNED_CONTAINERS[$id]="$metadata"
    printf 'SAFE_DELETE_CONTAINER %s (%s)\n' "$name" "$full_id"
  done
  clean_image_retention false true
  if [[ "$apply" != true ]]; then
    echo 'Preview only. Image candidates account for the listed one-off containers.'
    return 0
  fi
  for id in "${!PLANNED_CONTAINERS[@]}"; do
    metadata="${PLANNED_CONTAINERS[$id]}"
    full_id="${metadata%%|*}"
    [[ "$(container_cleanup_metadata "$full_id")" == "$metadata" ]] || {
      echo "[BLOCKED] container changed after preview: $full_id" >&2
      return 1
    }
    docker container rm "$full_id"
  done
  PLANNED_CONTAINERS=()
  clean_image_retention true true
}

case "${1:-}" in
  '')
    clean_unused_resources false
    ;;
  --image-retention)
    case "${2:-}" in
      '') lock_image_retention; clean_image_retention false ;;
      --apply) [[ $# -eq 2 ]] || { echo 'Usage: clean.sh --image-retention [--apply]' >&2; exit 2; }; lock_image_retention; clean_image_retention true ;;
      *) echo 'Usage: clean.sh --image-retention [--apply]' >&2; exit 2 ;;
    esac
    ;;
  --unused)
    if [[ $# -eq 1 ]]; then
      clean_unused_resources false
    elif [[ $# -eq 2 && "$2" == --apply ]]; then
      clean_unused_resources true
    else
      echo 'Usage: cleanup.sh --unused [--apply]' >&2
      exit 2
    fi
    ;;
  --image-history)
    case "${2:-}" in
      '') clean_image_history false ;;
      --apply) [[ $# -eq 2 ]] || { echo 'Usage: clean.sh --image-history [--apply]' >&2; exit 2; }; clean_image_history true ;;
      *) echo 'Usage: clean.sh --image-history [--apply]' >&2; exit 2 ;;
    esac
    ;;
  --aggressive)
    echo '[BLOCKED] --aggressive image pruning is not provenance-safe' >&2
    echo 'Required for: retain the current and one rollback release plus live application images' >&2
    exit 2
    ;;
  *)
    echo 'Usage: cleanup.sh [--unused [--apply] | --image-retention [--apply] | --image-history [--apply]]' >&2
    exit 2
    ;;
esac
