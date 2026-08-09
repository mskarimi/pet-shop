#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"

require_environment
set -a
. "$ENV_FILE"
set +a
[[ -n "${NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY:-}" ]] || {
  echo "Missing deployment-managed Medusa publishable API key." >&2
  exit 1
}

compose ps
compose exec -T nginx wget -q -O - http://127.0.0.1/healthz | grep -qx 'ok'
compose exec -T nginx wget -q -O /dev/null http://storefront:8000/
compose exec -T -e "MEDUSA_PUBLISHABLE_KEY=$NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY" nginx sh -ec \
  'wget -q --header="x-publishable-api-key: ${MEDUSA_PUBLISHABLE_KEY}" -O /dev/null http://backend:9000/store/custom'
unset NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
compose exec -T cms node -e "fetch('http://127.0.0.1:1337/api/articles?pagination%5BpageSize%5D=1').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
if [[ "${PETSHOP_SKIP_PUBLIC_EDGE:-false}" != true ]]; then
  compose exec -T storefront node -e "fetch(new URL('/healthz', process.env.NEXT_PUBLIC_BASE_URL)).then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
fi
echo "application stack health checks passed"
