#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "$0")/../../../.." && pwd)"
workspace="$(mktemp -d)"
container=""
cleanup() {
  if [[ -n "$container" ]]; then command docker stop "$container" >/dev/null; fi
  if [[ -e "$workspace/.medusa-admin-rbac-cutover" ]]; then unlink "$workspace/.medusa-admin-rbac-cutover"; fi
  unlink "$workspace/nginx.conf"
  rmdir "$workspace"
}
trap cleanup EXIT

template="$root/docker/nginx/templates/production.conf.template"
gate="$(grep -F 'if (-f /var/www/certbot/.medusa-admin-rbac-cutover)' "$template")"
cat > "$workspace/nginx.conf" <<EOF
events {}
http {
  server {
    listen 8080;
    server_name panel.test;
    $gate
    location / { return 200 'Admin reachable'; }
  }
  server {
    listen 8080;
    server_name shop.test;
    location / { return 200 'Store reachable'; }
  }
}
EOF
container="$(docker run --rm -d --network none \
  -v "$workspace/nginx.conf:/etc/nginx/nginx.conf:ro" \
  -v "$workspace:/var/www/certbot:ro" nginx:1.30.9-alpine)"
request() {
  docker exec "$container" wget -S -O - --header="Host: $1" "http://127.0.0.1:8080$2" 2>&1
}
touch "$workspace/.medusa-admin-rbac-cutover"
for route in /app /admin/users/me /auth/user/emailpass; do
  response="$(request panel.test "$route")" && exit 1
  grep -q '503' <<<"$response"
done
request shop.test /healthz | grep -q '200 OK'
unlink "$workspace/.medusa-admin-rbac-cutover"
request panel.test /app | grep -q '200 OK'

# Exercise the deploy admission check without connecting to any remote service.
repo="$root"
PANEL_DOMAIN=panel.test
eval "$(sed -n '/^assert_rbac_cutover_gate() {/,/^}/p' "$root/scripts/deploy/application/remote-deploy.sh")"
compose() { printf '%s\n' fake-backend; }
docker() { [[ "$already_rbac" == true ]]; }
curl() { printf '%s' "$edge_response"; }
already_rbac=false
edge_response=':200'
if assert_rbac_cutover_gate; then exit 1; fi
edge_response=':503'
if assert_rbac_cutover_gate; then exit 1; fi
edge_response='Medusa Admin RBAC cutover:503'
assert_rbac_cutover_gate
already_rbac=true
edge_response=':200'
assert_rbac_cutover_gate
unset -f docker
echo '[PASS] Admin cutover edge and deploy admission checks'
