#!/usr/bin/env bash
# Shared release-provenance implementation for successful deployments and
# bounded repair of an already healthy Application VPS. It never reads desired
# runtime tags as evidence of the running release.

release_state_source_tag() {
  [[ "$1" =~ ^source-[0-9a-f]{12}$ ]]
}

release_state_live_service_tag() {
  local service=$1 repository=$2 ids id state health image image_id tag
  ids="$(docker ps -q --filter 'label=com.docker.compose.project=pet-shop' --filter "label=com.docker.compose.service=$service")" || return 1
  [[ "$(printf '%s\n' "$ids" | sed '/^$/d' | wc -l | tr -d ' ')" == 1 ]] || return 1
  id="$ids"
  state="$(docker inspect --format '{{.State.Running}}' "$id")" || return 1
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$id")" || return 1
  image="$(docker inspect --format '{{.Config.Image}}' "$id")" || return 1
  image_id="$(docker inspect --format '{{.Image}}' "$id")" || return 1
  [[ "$state" == true && "$health" == healthy && "$image" =~ ^${repository}:source-[0-9a-f]{12}$ && "$image_id" =~ ^sha256:[0-9a-f]{64}$ ]] || return 1
  tag="${image#*:}"
  [[ "$(docker image inspect --format '{{.Id}}' "$repository:$tag")" == "$image_id" ]] || return 1
  printf '%s\n' "$tag"
}

release_state_read() {
  local service=$1 field=$2 record=${PETSHOP_RELEASE_RECORD_FILE:-/opt/pet-shop-application/runtime/successful-release.env}
  [[ -r "$record" ]] || return 1
  awk -F= -v key="${service}_${field}" '$1 == key { print $2; exit }' "$record"
}

release_state_reconcile() {
  local root=${PETSHOP_RELEASE_ROOT:-/opt/pet-shop-application} record temp service tag previous state repository
  local backend_live cms_live storefront_live migration_live old_current old_previous old_state
  backend_live="$(release_state_live_service_tag backend "${BACKEND_IMAGE:-pet-shop-backend}")" || { echo '[BLOCKED] Backend healthy running release provenance' >&2; return 1; }
  cms_live="$(release_state_live_service_tag cms "${CMS_IMAGE:-pet-shop-cms}")" || { echo '[BLOCKED] CMS healthy running release provenance' >&2; return 1; }
  storefront_live="$(release_state_live_service_tag storefront "${STOREFRONT_IMAGE:-pet-shop-storefront}")" || { echo '[BLOCKED] Storefront healthy running release provenance' >&2; return 1; }
  migration_live="$backend_live"
  docker image inspect "${BACKEND_MIGRATION_IMAGE:-pet-shop-backend-migration}:$migration_live" >/dev/null 2>&1 || { echo '[BLOCKED] Backend migration current image provenance' >&2; return 1; }
  record="${PETSHOP_RELEASE_RECORD_FILE:-$root/runtime/successful-release.env}"
  temp="$(mktemp "$root/runtime/.successful-release.XXXXXX")"; chmod 0600 "$temp"
  for service in BACKEND BACKEND_MIGRATION CMS STOREFRONT; do
    case "$service" in
      BACKEND) tag="$backend_live"; repository="${BACKEND_IMAGE:-pet-shop-backend}" ;;
      BACKEND_MIGRATION) tag="$migration_live"; repository="${BACKEND_MIGRATION_IMAGE:-pet-shop-backend-migration}" ;;
      CMS) tag="$cms_live"; repository="${CMS_IMAGE:-pet-shop-cms}" ;;
      STOREFRONT) tag="$storefront_live"; repository="${STOREFRONT_IMAGE:-pet-shop-storefront}" ;;
    esac
    old_current="$(release_state_read "$service" CURRENT_RELEASE 2>/dev/null || true)"
    old_previous="$(release_state_read "$service" PREVIOUS_RELEASE 2>/dev/null || true)"
    old_state="$(release_state_read "$service" ROLLBACK_STATE 2>/dev/null || true)"
    previous=''; state=uncertain
    if [[ "$old_current" == "$tag" && "$old_state" == available && "$old_previous" != "$tag" ]] && release_state_source_tag "$old_previous" && docker image inspect "$repository:$old_previous" >/dev/null 2>&1; then
      previous="$old_previous"; state=available
    elif [[ "$old_current" == "$tag" && "$old_state" == none && -z "$old_previous" ]]; then
      state=none
    fi
    printf '%s_CURRENT_RELEASE=%s\n%s_PREVIOUS_RELEASE=%s\n%s_ROLLBACK_STATE=%s\n' "$service" "$tag" "$service" "$previous" "$service" "$state" >>"$temp"
  done
  mv -f "$temp" "$record"; chmod 0600 "$record"
  echo '[PASS] authoritative running release state reconciled without build, migration, or service replacement'
}
