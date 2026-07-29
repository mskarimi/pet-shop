#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"

compose config >/dev/null
"$(dirname "$0")/verify-remote-services.sh"
compose up -d "$@"
for attempt in $(seq 1 24); do
  if "$(dirname "$0")/health-check.sh" >/dev/null 2>&1; then
    "$(dirname "$0")/status.sh"
    exit 0
  fi
  sleep 5
done
"$(dirname "$0")/status.sh"
echo "Timed out waiting for application health checks." >&2
exit 1
