#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "$0")/../../../.." && pwd)"
cleanup="$root/scripts/deploy/application/maintenance/cleanup.sh"
export FIXTURE
FIXTURE="$(mktemp -d)"
trap 'rm -rf -- "$FIXTURE"' EXIT
export PATH="$FIXTURE:$PATH"
export PETSHOP_RUNTIME_ENV_FILE="$FIXTURE/runtime"
export PETSHOP_RELEASE_RECORD_FILE="$FIXTURE/releases"
export PETSHOP_DEPLOY_LOCK_FILE="$FIXTURE/deploy.lock"

printf 'CMS_IMAGE_TAG=source-444444444444\n' >"$PETSHOP_RUNTIME_ENV_FILE"
for family in BACKEND BACKEND_MIGRATION CMS STOREFRONT; do
  printf '%s_CURRENT_RELEASE=source-111111111111\n' "$family"
  if [[ "$family" == BACKEND ]]; then
    printf '%s_PREVIOUS_RELEASE=\n%s_ROLLBACK_STATE=none\n' "$family" "$family"
  else
    printf '%s_PREVIOUS_RELEASE=source-222222222222\n%s_ROLLBACK_STATE=available\n' "$family" "$family"
  fi
done >"$PETSHOP_RELEASE_RECORD_FILE"

cat >"$FIXTURE/python3" <<'PYTHON'
#!/usr/bin/env bash
[[ "$#" == 3 ]] && exit 0
key=$5
awk -F= -v key="$key" '$1 == key {print $2; found=1} END {exit !found}' "$3"
PYTHON

cat >"$FIXTURE/docker" <<'DOCKER'
#!/usr/bin/env bash
set -Eeuo pipefail
repeat() { printf '%*s' 64 '' | tr ' ' "$1"; }
image() { printf 'sha256:%s' "$(repeat "$1")"; }
list_images() {
  printf 'pet-shop-cms source-111111111111 %s\n' "$(image 1)"
  printf 'pet-shop-cms source-222222222222 %s\n' "$(image 2)"
  printf 'pet-shop-cms source-333333333333 %s\n' "$(image 3)"
  printf 'pet-shop-cms source-444444444444 %s\n' "$(image 4)"
  printf 'pet-shop-cms source-555555555555 %s\n' "$(image 5)"
  printf 'pet-shop-cms source-666666666666 %s\n' "$(image 6)"
  printf 'pet-shop-cms source-777777777777 %s\n' "$(image 7)"
  printf 'pet-shop-backend source-888888888888 %s\n' "$(image 8)"
  printf '<none> <none> %s\n' "$(image 9)"
}
case "$1 $2" in
  'ps -aq')
    [[ -f "$FIXTURE/removed" ]] || echo eligible
    printf '%s\n' running stopped diagnostic foreign busy
    if [[ -f "$FIXTURE/removed" && "${SCENARIO:-}" == late-reference ]]; then echo late; fi
    ;;
  'inspect --format')
    if [[ "$3" == '{{.Image}}' ]]; then
      case "$4" in
        running) image 5 ;;
        stopped) image 6 ;;
        eligible|late) image 3 ;;
        *) image a ;;
      esac
      exit
    fi
    case "$4" in
      eligible|"$(repeat e)")
        status=exited
        if [[ "$4" != eligible && "${SCENARIO:-}" == container-restarted ]]; then status=running; fi
        printf '%s|/pet-shop-cms-run-fixture|%s|pet-shop|True|cms\n' "$(repeat e)" "$status" ;;
      running) printf '%s|/pet-shop-cms-1|running|pet-shop|False|cms\n' "$(repeat a)" ;;
      stopped) printf '%s|/pet-shop-cms-1|exited|pet-shop|False|cms\n' "$(repeat b)" ;;
      diagnostic) printf '%s|/migration-debug|exited|pet-shop|True|backend-migration-debug\n' "$(repeat c)" ;;
      foreign) printf '%s|/other-cms-run|exited|other|True|cms\n' "$(repeat d)" ;;
      busy) printf '%s|/pet-shop-cms-run-active|running|pet-shop|True|cms\n' "$(repeat f)" ;;
      *) exit 99 ;;
    esac
    ;;
  'image ls') list_images ;;
  'image inspect')
    if [[ "${3:-}" == --format ]]; then
      if [[ "$4" == '{{.Id}}' ]]; then
        if [[ "$5" == pet-shop-cms:source-333333333333 && "${SCENARIO:-}" == image-retagged ]]; then
          image a
        else
          list_images | awk -v ref="$5" '$1 ":" $2 == ref { print $3 }'
        fi
      else
        list_images | awk -v id="$5" '$3 == id { print $1 ":" $2 }'
        if [[ "$5" == "$(image 7)" ]]; then echo 'other:protected'; fi
      fi
    fi
    ;;
  'container rm')
    [[ "$#" == 3 && "$3" == "$(repeat e)" ]]
    touch "$FIXTURE/removed"
    echo container >>"$FIXTURE/mutations"
    ;;
  'image rm')
    [[ "$#" == 4 && "$3" == --no-prune && "$4" == "$(image 3)" && -f "$FIXTURE/removed" ]]
    echo image >>"$FIXTURE/mutations"
    ;;
  *) exit 99 ;;
esac
DOCKER
chmod +x "$FIXTURE/docker" "$FIXTURE/python3"

bash "$cleanup" >"$FIXTURE/preview"
[[ "$(grep -c '^SAFE_DELETE_CONTAINER ' "$FIXTURE/preview")" == 1 ]]
[[ "$(grep -c '^SAFE_DELETE ' "$FIXTURE/preview")" == 1 ]]
grep -q '^SAFE_DELETE pet-shop-cms:source-333333333333 ' "$FIXTURE/preview"
[[ ! -e "$FIXTURE/mutations" ]]

if bash "$cleanup" --image-retention --apply >"$FIXTURE/blocked" 2>&1; then
  echo '[FAIL] image-only retention accepted missing Backend rollback' >&2
  exit 1
fi
grep -q 'BACKEND has no proven rollback image' "$FIXTURE/blocked"
[[ ! -e "$FIXTURE/mutations" ]]

exec 8>"$PETSHOP_DEPLOY_LOCK_FILE"
flock -n 8
if bash "$cleanup" --unused --apply >"$FIXTURE/blocked" 2>&1; then
  echo '[FAIL] cleanup accepted an active deployment lock' >&2
  exit 1
fi
grep -q 'active Application deployment lock' "$FIXTURE/blocked"
flock -u 8
[[ ! -e "$FIXTURE/mutations" ]]

if SCENARIO=container-restarted bash "$cleanup" --unused --apply >"$FIXTURE/blocked" 2>&1; then
  echo '[FAIL] cleanup accepted a container restarted after preview' >&2
  exit 1
fi
grep -q 'container changed after preview' "$FIXTURE/blocked"
[[ ! -e "$FIXTURE/mutations" ]]

if SCENARIO=image-retagged bash "$cleanup" --unused --apply >"$FIXTURE/blocked" 2>&1; then
  echo '[FAIL] cleanup accepted an image tag that changed during inventory' >&2
  exit 1
fi
grep -q 'image changed during inventory' "$FIXTURE/blocked"
[[ ! -e "$FIXTURE/mutations" ]]

SCENARIO=late-reference bash "$cleanup" --unused --apply >"$FIXTURE/late"
[[ "$(cat "$FIXTURE/mutations")" == container ]]
grep -q 'referenced by a container' "$FIXTURE/late"
mv "$FIXTURE/removed" "$FIXTURE/removed-late"
mv "$FIXTURE/mutations" "$FIXTURE/mutations-late"

bash "$cleanup" --unused --apply >"$FIXTURE/apply"
[[ "$(cat "$FIXTURE/mutations")" == $'container\nimage' ]]
echo '[PASS] unused cleanup protects services, releases, aliases, and changed references'
