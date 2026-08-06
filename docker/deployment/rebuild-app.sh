#!/usr/bin/env bash
# Safely rebuild and redeploy one production service: backend, cms, storefront, or nginx.
# Usage: ./docker/deployment/rebuild-app.sh <service> [--no-cache]
# Defaults may be overridden with REPO_DIR, ENV_FILE, COMPOSE_FILE, and HEALTH_TIMEOUT.

set -Eeuo pipefail

readonly DEFAULT_REPO_DIR="/opt/pet-shop-application/repository"
readonly DEFAULT_ENV_FILE="/opt/pet-shop-application/.env.runtime"
readonly DEFAULT_COMPOSE_FILE="compose.production.yml"
readonly DEFAULT_HEALTH_TIMEOUT=180
readonly ROLLBACK_STABILITY_SECONDS=10

REPO_DIR="${REPO_DIR:-$DEFAULT_REPO_DIR}"
ENV_FILE="${ENV_FILE:-$DEFAULT_ENV_FILE}"
COMPOSE_FILE="${COMPOSE_FILE:-$DEFAULT_COMPOSE_FILE}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-$DEFAULT_HEALTH_TIMEOUT}"

usage() {
  printf 'Usage: %s <backend|cms|storefront|nginx> [--no-cache]\n' "${0##*/}" >&2
}

die() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

SERVICE="${1:-}"
NO_CACHE=false

[[ $# -ge 1 && $# -le 2 ]] || { usage; exit 1; }
case "$SERVICE" in
  backend|cms|storefront|nginx) ;;
  *) usage; die "unsupported service: $SERVICE" ;;
esac
if [[ $# -eq 2 ]]; then
  [[ "$2" == "--no-cache" ]] || { usage; die "unsupported option: $2"; }
  NO_CACHE=true
fi

[[ "$HEALTH_TIMEOUT" =~ ^[1-9][0-9]*$ ]] || die "HEALTH_TIMEOUT must be a positive number of seconds"
if [[ "$SERVICE" == "cms" && "$HEALTH_TIMEOUT" -lt 300 ]]; then
  EFFECTIVE_HEALTH_TIMEOUT=300
else
  EFFECTIVE_HEALTH_TIMEOUT="$HEALTH_TIMEOUT"
fi

if [[ "$COMPOSE_FILE" = /* ]]; then
  COMPOSE_PATH="$COMPOSE_FILE"
else
  COMPOSE_PATH="$REPO_DIR/$COMPOSE_FILE"
fi

[[ -d "$REPO_DIR" ]] || die "repository directory does not exist: $REPO_DIR"
[[ -f "$ENV_FILE" ]] || die "runtime environment file does not exist: $ENV_FILE"
[[ -f "$COMPOSE_PATH" ]] || die "Compose file does not exist: $COMPOSE_PATH"
command -v docker >/dev/null 2>&1 || die "Docker CLI is not available"
docker info >/dev/null 2>&1 || die "Docker daemon is not available"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is not available"

cd "$REPO_DIR"
COMPOSE=(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_PATH")

# Compose validation is intentionally quiet: rendered config can include secret values.
"${COMPOSE[@]}" config -q || die "Compose configuration is invalid"
mapfile -t CONFIGURED_SERVICES < <("${COMPOSE[@]}" config --services)
SERVICE_CONFIGURED=false
for configured_service in "${CONFIGURED_SERVICES[@]}"; do
  [[ "$configured_service" == "$SERVICE" ]] && SERVICE_CONFIGURED=true
done
"$SERVICE_CONFIGURED" || die "service is not present in the rendered Compose configuration: $SERVICE"

LOCK_DIR="/tmp/pawsland-rebuild-${SERVICE}.lock"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  die "another rebuild for $SERVICE is already running (lock: $LOCK_DIR)"
fi

ROLLBACK_TAG=""
ROLLBACK_TAG_ACTIVE=false
ROLLOUT_STARTED=false
ROLLBACK_RUNNING=false
cleanup() {
  local exit_code=$?
  if [[ "$ROLLBACK_TAG_ACTIVE" == true && -n "$ROLLBACK_TAG" ]]; then
    docker image rm "$ROLLBACK_TAG" >/dev/null 2>&1 || true
  fi
  rmdir "$LOCK_DIR" 2>/dev/null || true
  exit "$exit_code"
}
trap cleanup EXIT

mapfile -t CURRENT_CONTAINERS < <("${COMPOSE[@]}" ps -aq --no-trunc "$SERVICE")
[[ ${#CURRENT_CONTAINERS[@]} -eq 1 ]] || die "expected exactly one existing $SERVICE container; found ${#CURRENT_CONTAINERS[@]}"
OLD_CONTAINER_ID="${CURRENT_CONTAINERS[0]}"
OLD_IMAGE_REF="$(docker inspect --format '{{.Config.Image}}' "$OLD_CONTAINER_ID")"
OLD_IMAGE_ID="$(docker inspect --format '{{.Image}}' "$OLD_CONTAINER_ID")"
[[ -n "$OLD_IMAGE_REF" && -n "$OLD_IMAGE_ID" ]] || die "could not determine the existing $SERVICE image"

# config --images derives the configured replacement reference without printing the config.
mapfile -t CONFIGURED_IMAGES < <("${COMPOSE[@]}" config --images "$SERVICE")
[[ ${#CONFIGURED_IMAGES[@]} -eq 1 && -n "${CONFIGURED_IMAGES[0]}" ]] || die "could not determine the configured image reference for $SERVICE"
NEW_IMAGE_REF="${CONFIGURED_IMAGES[0]}"
[[ "$NEW_IMAGE_REF" != *"@"* ]] || die "digest-pinned image references cannot be safely retagged for rollback"

ROLLBACK_TAG="pawsland-rollback-${SERVICE}-$(date +%s)-$$-${RANDOM}${RANDOM}"
if docker image inspect "$ROLLBACK_TAG" >/dev/null 2>&1; then
  die "temporary rollback tag already exists; retry the rebuild"
fi
docker tag "$OLD_IMAGE_ID" "$ROLLBACK_TAG"
ROLLBACK_TAG_ACTIVE=true

image_is_used_by_any_container() {
  local image_id=$1 container_id container_image all_container_ids
  all_container_ids="$(docker ps -aq)" || return 2
  [[ -n "$all_container_ids" ]] || return 1
  local -a all_containers
  mapfile -t all_containers <<<"$all_container_ids"
  for container_id in "${all_containers[@]}"; do
    container_image="$(docker inspect --format '{{.Image}}' "$container_id")" || return 2
    [[ "$container_image" == "$image_id" ]] && return 0
  done
  return 1
}

remove_image_if_unused() {
  local image_id=$1 description=$2 usage_status
  if image_is_used_by_any_container "$image_id"; then
    printf 'Keeping %s image: it is used by another container.\n' "$description" >&2
    return 0
  fi
  usage_status=$?
  if [[ "$usage_status" -ne 1 ]]; then
    printf 'Keeping %s image: could not safely verify container usage.\n' "$description" >&2
    return 0
  fi
  if docker image rm "$image_id" >/dev/null 2>&1; then
    printf 'Removed unused %s image.\n' "$description"
  else
    printf 'Keeping %s image: Docker did not remove it safely.\n' "$description" >&2
  fi
}

container_state_is_valid() {
  local container_id=$1 status health restart_count
  status="$(docker inspect --format '{{.State.Status}}' "$container_id" 2>/dev/null || true)"
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$container_id" 2>/dev/null || true)"
  restart_count="$(docker inspect --format '{{.RestartCount}}' "$container_id" 2>/dev/null || true)"

  case "$status" in
    exited|dead|restarting|removing|"") return 2 ;;
    running) ;;
    *) return 2 ;;
  esac
  [[ "$restart_count" =~ ^[0-9]+$ && "$restart_count" -eq 0 ]] || return 2
  [[ "$health" == "none" || "$health" == "healthy" ]] || return 1
  return 0
}

verify_service() {
  local container_id=$1 timeout=$2 started_at now stable_since=0
  started_at=$(date +%s)
  while :; do
    if container_state_is_valid "$container_id"; then
      now=$(date +%s)
      if [[ "$stable_since" -eq 0 ]]; then
        stable_since=$now
      fi
      if (( now - stable_since >= ROLLBACK_STABILITY_SECONDS )); then
        if [[ "$SERVICE" == "nginx" ]]; then
          docker exec "$container_id" nginx -t >/dev/null || return 3
        elif [[ "$SERVICE" == "storefront" ]]; then
          docker exec "$container_id" node -e "fetch(new URL('/healthz', process.env.NEXT_PUBLIC_BASE_URL)).then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))" || return 3
        fi
        return 0
      fi
    else
      case $? in
        1) stable_since=0 ;; # Container health check is still starting.
        *) return 2 ;;
      esac
    fi
    now=$(date +%s)
    (( now - started_at < timeout )) || return 1
    sleep 2
  done
}

rollback() {
  local failed_container_id=$1 failed_image_id=$2 rollback_container_id
  ROLLBACK_RUNNING=true
  printf 'ROLLBACK: replacement for %s did not become healthy.\n' "$SERVICE" >&2
  if [[ -n "$failed_container_id" ]] && docker inspect "$failed_container_id" >/dev/null 2>&1; then
    docker logs --tail 120 "$failed_container_id" >&2 || true
  else
    "${COMPOSE[@]}" logs --tail 120 "$SERVICE" >&2 || true
  fi

  if [[ -n "$failed_container_id" && "$failed_container_id" != "$OLD_CONTAINER_ID" ]] && docker inspect "$failed_container_id" >/dev/null 2>&1; then
    if ! docker rm -f "$failed_container_id" >/dev/null; then
      printf 'CRITICAL: failed replacement container could not be removed; preserving both images.\n' >&2
      ROLLBACK_TAG_ACTIVE=false
      return 1
    fi
  fi

  # Restore the exact old image under the reference selected by the rendered Compose service.
  if ! docker tag "$OLD_IMAGE_ID" "$NEW_IMAGE_REF"; then
    printf 'CRITICAL: rollback could not restore the old image tag; preserving both images.\n' >&2
    ROLLBACK_TAG_ACTIVE=false
    return 1
  fi
  if ! "${COMPOSE[@]}" up -d --no-deps --force-recreate "$SERVICE"; then
    printf 'CRITICAL: rollback could not recreate %s; preserving both images.\n' "$SERVICE" >&2
    ROLLBACK_TAG_ACTIVE=false
    return 1
  fi
  if ! rollback_container_id="$("${COMPOSE[@]}" ps -q --no-trunc "$SERVICE" | head -n 1)"; then
    printf 'CRITICAL: rollback container status could not be determined; preserving both images.\n' >&2
    ROLLBACK_TAG_ACTIVE=false
    return 1
  fi
  if [[ -z "$rollback_container_id" ]] || ! verify_service "$rollback_container_id" "$EFFECTIVE_HEALTH_TIMEOUT"; then
    printf 'CRITICAL: rollback for %s is not healthy; preserving both images.\n' "$SERVICE" >&2
    ROLLBACK_TAG_ACTIVE=false
    return 1
  fi

  docker image rm "$ROLLBACK_TAG" >/dev/null 2>&1 || true
  ROLLBACK_TAG_ACTIVE=false
  if [[ "$failed_image_id" != "$OLD_IMAGE_ID" ]]; then
    remove_image_if_unused "$failed_image_id" "failed replacement"
  fi
  printf 'Rollback for %s completed; the rebuild remains failed.\n' "$SERVICE" >&2
  return 0
}

handle_signal() {
  trap - HUP INT TERM
  printf 'Interrupted while rebuilding %s.\n' "$SERVICE" >&2
  if [[ "$ROLLBACK_RUNNING" == true ]]; then
    printf 'CRITICAL: rollback was interrupted; preserving both images for manual recovery.\n' >&2
    ROLLBACK_TAG_ACTIVE=false
  elif [[ "$ROLLOUT_STARTED" == true ]]; then
    rollback "${NEW_CONTAINER_ID:-}" "${NEW_IMAGE_ID:-$OLD_IMAGE_ID}" || true
  fi
  exit 1
}
trap handle_signal HUP INT TERM

if [[ "$SERVICE" == "nginx" ]]; then
  # nginx has no build stanza in compose.production.yml; its configured pinned image is redeployed.
  printf 'Nginx has no Compose build definition; redeploying its configured image.\n'
else
  BUILD_ARGS=(build --pull=false)
  [[ "$NO_CACHE" == true ]] && BUILD_ARGS+=(--no-cache)
  if ! "${COMPOSE[@]}" "${BUILD_ARGS[@]}" "$SERVICE"; then
    printf 'Build failed; the existing %s container was not replaced.\n' "$SERVICE" >&2
    exit 1
  fi
fi

ROLLOUT_STARTED=true
if ! "${COMPOSE[@]}" up -d --no-deps --force-recreate "$SERVICE"; then
  if ! FAILED_CONTAINER_ID="$("${COMPOSE[@]}" ps -aq --no-trunc "$SERVICE" | head -n 1)"; then
    FAILED_CONTAINER_ID=""
  fi
  FAILED_IMAGE_ID="$(docker inspect --format '{{.Image}}' "$FAILED_CONTAINER_ID" 2>/dev/null || true)"
  rollback "$FAILED_CONTAINER_ID" "${FAILED_IMAGE_ID:-$OLD_IMAGE_ID}" || exit 1
  exit 1
fi

if ! NEW_CONTAINER_ID="$("${COMPOSE[@]}" ps -q --no-trunc "$SERVICE" | head -n 1)"; then
  NEW_CONTAINER_ID=""
fi
NEW_IMAGE_ID="$(docker inspect --format '{{.Image}}' "$NEW_CONTAINER_ID" 2>/dev/null || true)"
if [[ -z "$NEW_CONTAINER_ID" || -z "$NEW_IMAGE_ID" ]] || ! verify_service "$NEW_CONTAINER_ID" "$EFFECTIVE_HEALTH_TIMEOUT"; then
  rollback "$NEW_CONTAINER_ID" "${NEW_IMAGE_ID:-$OLD_IMAGE_ID}" || exit 1
  exit 1
fi

# Compose normally deletes the replaced container during force-recreate; remove it only if it remains.
if [[ "$OLD_CONTAINER_ID" != "$NEW_CONTAINER_ID" ]] && docker inspect "$OLD_CONTAINER_ID" >/dev/null 2>&1; then
  docker rm -f "$OLD_CONTAINER_ID" >/dev/null
fi
docker image rm "$ROLLBACK_TAG" >/dev/null 2>&1 || true
ROLLBACK_TAG_ACTIVE=false
if [[ "$OLD_IMAGE_ID" != "$NEW_IMAGE_ID" ]]; then
  remove_image_if_unused "$OLD_IMAGE_ID" "replaced"
fi

printf 'Rollout succeeded for %s. Final service status:\n' "$SERVICE"
"${COMPOSE[@]}" ps "$SERVICE"
