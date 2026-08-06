#!/usr/bin/env bash
# Rebuild and safely redeploy the production backend service.

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec "$SCRIPT_DIR/rebuild-app.sh" backend "$@"
