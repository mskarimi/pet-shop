#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
remote="$root/scripts/deploy/application/remote-deploy.sh"
temp_root="$(mktemp -d)"
trap 'rm -rf "$temp_root"' EXIT

source /dev/stdin <<<"$(awk '
  /^record_successful_releases\(\) \{/ { capture = 1 }
  capture { print }
  capture && /^}$/ { exit }
' "$remote")"

release_state_live_service_tag() {
  case "$1" in
    backend) printf '%s\n' "$live_backend_tag" ;;
    cms) printf '%s\n' "$live_cms_tag" ;;
    storefront) printf '%s\n' "$live_storefront_tag" ;;
  esac
}

docker() {
  [[ "$1 $2" == 'image inspect' ]] || return 1
}

assert_value() {
  local record=$1 key=$2 expected=$3 actual
  actual="$(awk -F= -v key="$key" '$1 == key { print $2; exit }' "$record")"
  [[ "$actual" == "$expected" ]] || {
    echo "[FAIL] $key expected $expected, got $actual" >&2
    exit 1
  }
}

run_recording() {
  root="$temp_root/application"
  mkdir -p "$root/runtime"
  BACKEND_IMAGE=pet-shop-backend
  BACKEND_MIGRATION_IMAGE=pet-shop-backend-migration
  CMS_IMAGE=pet-shop-cms
  STOREFRONT_IMAGE=pet-shop-storefront
  record_successful_releases
}

record="$temp_root/application/runtime/successful-release.env"

live_backend_tag="source-111111111111"
live_cms_tag="source-222222222222"
live_storefront_tag="source-36f68c8bb3ae"
pre_deploy_backend_tag=''
pre_deploy_cms_tag=''
pre_deploy_storefront_tag=''
run_recording
assert_value "$record" BACKEND_CURRENT_RELEASE source-111111111111
assert_value "$record" BACKEND_PREVIOUS_RELEASE ''
assert_value "$record" BACKEND_ROLLBACK_STATE none
assert_value "$record" CMS_CURRENT_RELEASE source-222222222222
assert_value "$record" CMS_PREVIOUS_RELEASE ''
assert_value "$record" CMS_ROLLBACK_STATE none
assert_value "$record" STOREFRONT_CURRENT_RELEASE source-36f68c8bb3ae
assert_value "$record" STOREFRONT_PREVIOUS_RELEASE ''
assert_value "$record" STOREFRONT_ROLLBACK_STATE none

cat >"$record" <<'EOF'
BACKEND_CURRENT_RELEASE=source-111111111111
BACKEND_PREVIOUS_RELEASE=
BACKEND_ROLLBACK_STATE=none
BACKEND_MIGRATION_CURRENT_RELEASE=source-111111111111
BACKEND_MIGRATION_PREVIOUS_RELEASE=
BACKEND_MIGRATION_ROLLBACK_STATE=none
CMS_CURRENT_RELEASE=source-222222222222
CMS_PREVIOUS_RELEASE=
CMS_ROLLBACK_STATE=none
STOREFRONT_CURRENT_RELEASE=source-36f68c8bb3ae
STOREFRONT_PREVIOUS_RELEASE=
STOREFRONT_ROLLBACK_STATE=none
EOF

live_backend_tag="source-333333333333"
live_cms_tag="source-444444444444"
live_storefront_tag="source-555555555555"
pre_deploy_backend_tag="source-111111111111"
pre_deploy_cms_tag="source-222222222222"
pre_deploy_storefront_tag="source-36f68c8bb3ae"
run_recording
assert_value "$record" BACKEND_CURRENT_RELEASE source-333333333333
assert_value "$record" BACKEND_PREVIOUS_RELEASE source-111111111111
assert_value "$record" BACKEND_ROLLBACK_STATE available
assert_value "$record" CMS_CURRENT_RELEASE source-444444444444
assert_value "$record" CMS_PREVIOUS_RELEASE source-222222222222
assert_value "$record" CMS_ROLLBACK_STATE available
assert_value "$record" STOREFRONT_CURRENT_RELEASE source-555555555555
assert_value "$record" STOREFRONT_PREVIOUS_RELEASE source-36f68c8bb3ae
assert_value "$record" STOREFRONT_ROLLBACK_STATE available

echo '[PASS] target-aware successful release recording'
