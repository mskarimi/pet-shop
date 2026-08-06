#!/usr/bin/env bash
# Safely redeploy the production Nginx service.

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec "$SCRIPT_DIR/rebuild-app.sh" nginx "$@"
