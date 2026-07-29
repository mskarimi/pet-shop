#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"
if [[ $# -gt 0 ]] && ! service_name_is_valid "$1"; then echo "Usage: $0 [backend|storefront|cms|nginx]" >&2; exit 2; fi
compose restart "$@"
"$(dirname "$0")/health-check.sh"
