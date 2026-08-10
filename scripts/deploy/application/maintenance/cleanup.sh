#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/../remote/common.sh"

readonly RELEASE_RECORD_FILE="${PETSHOP_RELEASE_RECORD_FILE:-/opt/pet-shop-application/runtime/successful-release.env}"
readonly DEPLOY_LOCK_FILE="${PETSHOP_DEPLOY_LOCK_FILE:-$(dirname "$ROOT_DIR")/deploy.lock}"
declare -A SERVICE_REPOSITORIES=()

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

image_is_container_referenced() {
  local image_id=$1 container_id container_image container_ids
  container_ids="$(docker ps -aq)" || return 2
  while IFS= read -r container_id; do
    [[ -n "$container_id" ]] || continue
    container_image="$(docker inspect --format '{{.Image}}' "$container_id")" || return 2
    [[ "$container_image" == "$image_id" ]] && return 0
  done <<<"$container_ids"
  return 1
}

image_has_retained_tag() {
  local image_id=$1 repository=$2 current=$3 rollback=$4 ref
  while IFS= read -r ref; do
    [[ "$ref" == "$repository:$current" || "$ref" == "$repository:$rollback" ]] && return 0
  done < <(docker image inspect --format '{{range .RepoTags}}{{println .}}{{end}}' "$image_id")
  return 1
}

clean_image_retention() {
  local apply=${1:-false} service repository current rollback tag image_id ref
  command -v flock >/dev/null || { echo '[BLOCKED] flock cleanup lock' >&2; exit 1; }
  exec 9>"$DEPLOY_LOCK_FILE"
  flock -n 9 || { echo '[BLOCKED] active Application deployment lock' >&2; exit 1; }
  ! ps -eo args= | grep -E '[d]ocker compose .*compose\.production\.yml (build|run|up)|[m]igrate-(backend|cms)\.sh' >/dev/null || {
    echo '[BLOCKED] active Application deployment work' >&2
    exit 1
  }
  require_environment
  command -v python3 >/dev/null || { echo '[BLOCKED] python3 dotenv reader' >&2; exit 1; }
  dotenv="$ROOT_DIR/scripts/deploy/shared/dotenv.py"
  SERVICE_REPOSITORIES=(
    [BACKEND]="$(python3 "$dotenv" --file "$ENV_FILE" --get BACKEND_IMAGE --allow-empty 2>/dev/null || printf '%s' pet-shop-backend)"
    [BACKEND_MIGRATION]="$(python3 "$dotenv" --file "$ENV_FILE" --get BACKEND_MIGRATION_IMAGE --allow-empty 2>/dev/null || printf '%s' pet-shop-backend-migration)"
    [CMS]="$(python3 "$dotenv" --file "$ENV_FILE" --get CMS_IMAGE --allow-empty 2>/dev/null || printf '%s' pet-shop-cms)"
    [STOREFRONT]="$(python3 "$dotenv" --file "$ENV_FILE" --get STOREFRONT_IMAGE --allow-empty 2>/dev/null || printf '%s' pet-shop-storefront)"
  )
  for service in BACKEND BACKEND_MIGRATION CMS STOREFRONT; do
    repository="${SERVICE_REPOSITORIES[$service]}"
    current="$(recorded_release "$service" CURRENT 2>/dev/null || true)"
    rollback="$(recorded_release "$service" PREVIOUS 2>/dev/null || true)"
    [[ -n "$current" && -n "$rollback" && "$current" != "$rollback" ]] || { echo "[BLOCKED] $service current/rollback release provenance" >&2; exit 1; }
    docker image inspect "$repository:$current" "$repository:$rollback" >/dev/null 2>&1 || { echo "[BLOCKED] $service retained image provenance" >&2; exit 1; }
    printf '%s current=%s rollback=%s\n' "$service" "$current" "$rollback"
  done
  while read -r repository tag image_id; do
    service=""
    for candidate in BACKEND BACKEND_MIGRATION CMS STOREFRONT; do [[ "${SERVICE_REPOSITORIES[$candidate]}" == "$repository" ]] && service="$candidate"; done
    [[ -n "$service" ]] || continue
    is_source_tag "$tag" || continue
    current="$(recorded_release "$service" CURRENT)"; rollback="$(recorded_release "$service" PREVIOUS)"
    [[ "$tag" == "$current" || "$tag" == "$rollback" ]] && continue
    ref="$repository:$tag"
    image_id="$(docker image inspect --format '{{.Id}}' "$ref")" || {
      echo "[BLOCKED] unable to resolve $ref to an exact image ID" >&2
      exit 1
    }
    if image_is_container_referenced "$image_id"; then
      printf 'KEEP %s (%s): referenced by a container\n' "$ref" "$image_id"
      continue
    elif [[ $? -eq 2 ]]; then
      echo "[BLOCKED] unable to inspect all container references for $ref" >&2
      exit 1
    fi
    if image_has_retained_tag "$image_id" "$repository" "$current" "$rollback"; then
      printf 'KEEP %s (%s): also tagged as a retained release image\n' "$ref" "$image_id"
      continue
    fi
    if [[ "$apply" != true ]]; then
      printf 'SAFE_DELETE %s (%s)\n' "$ref" "$image_id"
      continue
    fi
    docker image rm "$image_id" || {
      echo "[BLOCKED] Docker retained $ref; no force removal attempted" >&2
      exit 1
    }
    printf 'REMOVED %s (%s)\n' "$ref" "$image_id"
  done < <(docker image ls --format '{{.Repository}} {{.Tag}} {{.ID}}')
}

case "${1:-}" in
  '')
    # Existing behavior: only remove stopped containers from this Compose project.
    compose rm -f -s
    ;;
  --image-retention)
    case "${2:-}" in
      '') clean_image_retention false ;;
      --apply) [[ $# -eq 2 ]] || { echo 'Usage: clean.sh --image-retention [--apply]' >&2; exit 2; }; clean_image_retention true ;;
      *) echo 'Usage: clean.sh --image-retention [--apply]' >&2; exit 2 ;;
    esac
    ;;
  --aggressive)
    echo '[BLOCKED] --aggressive image pruning is not provenance-safe' >&2
    echo 'Required for: retain the current and one rollback release plus live application images' >&2
    exit 2
    ;;
  *)
    echo 'Usage: clean.sh [--image-retention [--apply]]' >&2
    exit 2
    ;;
esac
