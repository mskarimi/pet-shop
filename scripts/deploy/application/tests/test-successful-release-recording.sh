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
  backend_tag="source-111111111111"
  backend_migration_tag="source-111111111111"
  cms_tag="source-222222222222"
  storefront_tag="source-36f68c8bb3ae"
  record_successful_releases
}

record="$temp_root/application/runtime/successful-release.env"

run_recording
assert_value "$record" BACKEND_CURRENT_RELEASE source-111111111111
assert_value "$record" BACKEND_PREVIOUS_RELEASE ''
assert_value "$record" CMS_CURRENT_RELEASE source-222222222222
assert_value "$record" CMS_PREVIOUS_RELEASE ''
assert_value "$record" STOREFRONT_CURRENT_RELEASE source-36f68c8bb3ae
assert_value "$record" STOREFRONT_PREVIOUS_RELEASE ''

cat >"$record" <<'EOF'
BACKEND_CURRENT_RELEASE=source-111111111111
BACKEND_PREVIOUS_RELEASE=source-aaaaaaaaaaaa
BACKEND_MIGRATION_CURRENT_RELEASE=source-111111111111
BACKEND_MIGRATION_PREVIOUS_RELEASE=source-aaaaaaaaaaaa
CMS_CURRENT_RELEASE=source-222222222222
CMS_PREVIOUS_RELEASE=source-bbbbbbbbbbbb
STOREFRONT_CURRENT_RELEASE=source-c2657d1b307c
STOREFRONT_PREVIOUS_RELEASE=source-cccccccccccc
EOF

run_recording
assert_value "$record" BACKEND_CURRENT_RELEASE source-111111111111
assert_value "$record" BACKEND_PREVIOUS_RELEASE source-aaaaaaaaaaaa
assert_value "$record" CMS_CURRENT_RELEASE source-222222222222
assert_value "$record" CMS_PREVIOUS_RELEASE source-bbbbbbbbbbbb
assert_value "$record" STOREFRONT_CURRENT_RELEASE source-36f68c8bb3ae
assert_value "$record" STOREFRONT_PREVIOUS_RELEASE source-c2657d1b307c

echo '[PASS] target-aware successful release recording'
