#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"

build=false; pull=false; migrate=false; service=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --build) build=true ;;
    --pull) pull=true ;;
    --migrate) migrate=true ;;
    --no-migrate) migrate=false ;;
    --service) service="${2:?--service needs a service name}"; shift; service_name_is_valid "$service" || { echo "Invalid service: $service" >&2; exit 2; } ;;
    --tag) export IMAGE_TAG="${2:?--tag needs a value}"; shift ;;
    *) echo "Usage: $0 [--build|--pull] [--migrate|--no-migrate] [--service NAME] [--tag TAG]" >&2; exit 2 ;;
  esac
  shift
done

compose config >/dev/null
if $pull; then
  if [[ -n "$service" ]]; then compose pull "$service"; else compose pull; fi
fi
if $build; then
  if [[ -n "$service" ]]; then compose build "$service"; else compose build; fi
fi
"$(dirname "$0")/verify-remote-services.sh"
compose run --rm --no-deps nginx nginx -t
if $migrate; then
  "$(dirname "$0")/migrate-backend.sh"
  "$(dirname "$0")/migrate-cms.sh"
fi
if [[ -n "$service" ]]; then
  compose up -d --remove-orphans "$service"
else
  compose up -d --remove-orphans
fi
"$(dirname "$0")/health-check.sh"
compose images
