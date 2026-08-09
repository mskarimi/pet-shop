#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"

readonly RELEASE_RECORD_FILE="${PETSHOP_RELEASE_RECORD_FILE:-/opt/pet-shop-application/runtime/successful-release.env}"
readonly DEPLOY_LOCK_FILE="${PETSHOP_DEPLOY_LOCK_FILE:-$(dirname "$ROOT_DIR")/deploy.lock}"
APPLICATION_REPOSITORIES=()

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

release_is_complete() {
  local tag=$1 repository
  is_source_tag "$tag" || return 1
  for repository in "${APPLICATION_REPOSITORIES[@]}"; do
    docker image inspect "$repository:$tag" >/dev/null 2>&1 || return 1
  done
}

recorded_release() {
  local key=$1 value
  [[ -r "$RELEASE_RECORD_FILE" ]] || return 1
  value="$(awk -F= -v key="$key" '$1 == key { print $2; exit }' "$RELEASE_RECORD_FILE")"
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
  local image_id=$1 current=$2 rollback=$3 ref repository
  while IFS= read -r ref; do
    for repository in "${APPLICATION_REPOSITORIES[@]}"; do
      [[ "$ref" == "$repository:$current" || "$ref" == "$repository:$rollback" ]] && return 0
    done
  done < <(docker image inspect --format '{{range .RepoTags}}{{println .}}{{end}}' "$image_id")
  return 1
}

clean_image_retention() {
  local apply=${1:-false} current rollback recorded_current recorded_previous repository tag image_id ref
  command -v flock >/dev/null || { echo '[BLOCKED] flock cleanup lock' >&2; exit 1; }
  exec 9>"$DEPLOY_LOCK_FILE"
  flock -n 9 || { echo '[BLOCKED] active Application deployment lock' >&2; exit 1; }
  ! ps -eo args= | grep -E '[d]ocker compose .*compose\.production\.yml (build|run|up)|[m]igrate-(backend|cms)\.sh' >/dev/null || {
    echo '[BLOCKED] active Application deployment work' >&2
    exit 1
  }
  require_environment
  command -v python3 >/dev/null || { echo '[BLOCKED] python3 dotenv reader' >&2; exit 1; }
  current="$(python3 "$ROOT_DIR/scripts/production/dotenv.py" --file "$ENV_FILE" --get IMAGE_TAG)" || exit 1
  APPLICATION_REPOSITORIES=(
    "$(python3 "$ROOT_DIR/scripts/production/dotenv.py" --file "$ENV_FILE" --get BACKEND_IMAGE --allow-empty 2>/dev/null || printf '%s' pet-shop-backend)"
    "$(python3 "$ROOT_DIR/scripts/production/dotenv.py" --file "$ENV_FILE" --get BACKEND_MIGRATION_IMAGE --allow-empty 2>/dev/null || printf '%s' pet-shop-backend-migration)"
    "$(python3 "$ROOT_DIR/scripts/production/dotenv.py" --file "$ENV_FILE" --get CMS_IMAGE --allow-empty 2>/dev/null || printf '%s' pet-shop-cms)"
    "$(python3 "$ROOT_DIR/scripts/production/dotenv.py" --file "$ENV_FILE" --get STOREFRONT_IMAGE --allow-empty 2>/dev/null || printf '%s' pet-shop-storefront)"
  )
  release_is_complete "$current" || {
    echo '[BLOCKED] current complete application release image set' >&2
    exit 1
  }

  recorded_current="$(recorded_release CURRENT_RELEASE 2>/dev/null || true)"
  recorded_previous="$(recorded_release PREVIOUS_RELEASE 2>/dev/null || true)"
  [[ "$recorded_current" == "$current" ]] && release_is_complete "$recorded_previous" || {
    echo '[BLOCKED] successful current and previous release record provenance' >&2
    exit 1
  }
  rollback="$recorded_previous"
  [[ -n "$rollback" && "$rollback" != "$current" ]] || {
    echo '[BLOCKED] immediately previous coherent successful release provenance' >&2
    exit 1
  }

  printf 'Current release: %s\nRollback release: %s\n' "$current" "$rollback"
  while read -r repository tag image_id; do
    is_application_repository "$repository" || continue
    is_source_tag "$tag" || continue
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
    if image_has_retained_tag "$image_id" "$current" "$rollback"; then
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
