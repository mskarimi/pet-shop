#!/usr/bin/env bash
# Hermetic behavioural coverage for cleanup.sh --image-history.  It replaces
# docker with a fixture-driven command; it never connects to a Docker daemon.
set -Eeuo pipefail

if ((BASH_VERSINFO[0] < 4)); then
  echo '[SKIP] image-history fixture requires Bash 4+ (production uses Bash 4+)'
  exit 0
fi

root="$(cd "$(dirname "$0")/../../../.." && pwd)"
cleanup="$root/scripts/deploy/application/maintenance/cleanup.sh"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"

cat >"$tmp/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
set -Eeuo pipefail
db=${MOCK_DOCKER_DB:?}; log=${MOCK_DOCKER_LOG:?}; refs=${MOCK_DOCKER_REFS:?}
lookup() { awk -F'|' -v q="$1" '$1":"$2==q || $3==q {print; exit}' "$db"; }
case "$1 ${2:-}" in
  'ps -aq') cut -d'|' -f1 "$refs" ;;
  'inspect --format')
    cid=${4:?}; line=$(awk -F'|' -v q="$cid" '$1==q {print; exit}' "$refs")
    [[ -n "$line" ]] || exit 1; printf '%s\n' "${line#*|}"
    ;;
  'image ls') awk -F'|' '{printf "%s\t%s\t%s\n", $1,$2,$3}' "$db" ;;
  'image inspect')
    format=$4; q=$5; line=$(lookup "$q")
    [[ -n "$line" ]] || exit 1
    IFS='|' read -r repo tag id created size <<<"$line"
    case "$format" in
      '{{.Id}}') printf '%s\n' "$id" ;;
      '{{.Created}}') printf '%s\n' "$created" ;;
      '{{.Size}}') printf '%s\n' "$size" ;;
      *) exit 2 ;;
    esac
    ;;
  'image rm')
    id=$3; printf 'rm %s\n' "$id" >>"$log"
    awk -F'|' -v q="$id" '$3 != q' "$db" >"$db.next"; mv "$db.next" "$db"
    ;;
  *) printf 'unexpected docker invocation: %q\n' "$*" >&2; exit 2 ;;
esac
DOCKER
chmod +x "$tmp/bin/docker"

run_case() {
  local name=$1 apply=$2 images=$3 refs=${4:-}
  printf '%s\n' "$images" >"$tmp/$name.images"
  printf '%s\n' "$refs" >"$tmp/$name.refs"
  : >"$tmp/$name.log"
  PATH="$tmp/bin:$PATH" MOCK_DOCKER_DB="$tmp/$name.images" MOCK_DOCKER_REFS="$tmp/$name.refs" MOCK_DOCKER_LOG="$tmp/$name.log" PETSHOP_DEPLOY_LOCK_FILE="$tmp/$name.lock" bash "$cleanup" --image-history $apply >"$tmp/$name.out" 2>"$tmp/$name.err"
}
assert_has() { grep -Fq "$2" "$1" || { echo "[FAIL] expected $2 in $1" >&2; exit 1; }; }
assert_empty() { [[ ! -s "$1" ]] || { echo "[FAIL] expected empty $1" >&2; exit 1; }; }

# referenced current plus three historical: only the newest unreferenced image
# is a fallback; the two older IDs are exact removal candidates on apply.
images=$'pet-shop-backend|source-current|sha256:current|2026-01-04T00:00:00Z|10\npet-shop-backend|source-new|sha256:new|2026-01-03T00:00:00Z|10\npet-shop-backend|source-old1|sha256:old1|2026-01-02T00:00:00Z|10\npet-shop-backend|source-old2|sha256:old2|2026-01-01T00:00:00Z|10'
run_case baseline '' "$images" 'running|sha256:current'
assert_has "$tmp/baseline.out" 'source-current|sha256:current|2026-01-04T00:00:00Z|running|KEEP_CONTAINER_REFERENCE'
assert_has "$tmp/baseline.out" 'source-new|sha256:new|2026-01-03T00:00:00Z|-|KEEP_HISTORICAL_FALLBACK'
assert_has "$tmp/baseline.out" 'source-old1|sha256:old1|2026-01-02T00:00:00Z|-|DELETE_OBSOLETE_HISTORY'
assert_empty "$tmp/baseline.log"
run_case apply --apply "$images" 'stopped-migration|sha256:current'
assert_has "$tmp/apply.log" 'rm sha256:old1'; assert_has "$tmp/apply.log" 'rm sha256:old2'
! grep -q -- '-f\|prune\| container \| volume \| network ' "$tmp/apply.log"

# Timestamp ties are deliberately retained together, with no arbitrary sort.
ties=$'pet-shop-storefront|source-current|sha256:live|2026-01-04T00:00:00Z|10\npet-shop-storefront|source-a|sha256:a|2026-01-03T00:00:00Z|10\npet-shop-storefront|source-b|sha256:b|2026-01-03T00:00:00Z|10\npet-shop-storefront|source-old|sha256:old|2026-01-01T00:00:00Z|10'
run_case ties '' "$ties" 'running|sha256:live'
assert_has "$tmp/ties.out" 'source-a|sha256:a|2026-01-03T00:00:00Z|-|KEEP_HISTORICAL_FALLBACK'
assert_has "$tmp/ties.out" 'source-b|sha256:b|2026-01-03T00:00:00Z|-|KEEP_HISTORICAL_FALLBACK'

# A shared ID is kept globally when one alias is protected by a stopped
# container, even if another target alias is old history.
shared=$'pet-shop-backend|source-old|sha256:shared|2026-01-01T00:00:00Z|10\npet-shop-storefront|source-current|sha256:shared|2026-01-01T00:00:00Z|10\npet-shop-storefront|source-new|sha256:new|2026-01-02T00:00:00Z|10'
run_case shared '' "$shared" 'stopped|sha256:shared'
assert_has "$tmp/shared.out" 'KEEP_CONTAINER_REFERENCE'

# An arbitrary non-target alias always defeats a target-history deletion.
utility=$'pet-shop-storefront|source-old|sha256:tagged|2026-01-01T00:00:00Z|10\nnginx|1.27|sha256:tagged|2026-01-01T00:00:00Z|10\npet-shop-storefront|source-new|sha256:new|2026-01-02T00:00:00Z|10'
run_case utility '' "$utility" ''
assert_has "$tmp/utility.out" 'KEEP_NON_TARGET_TAG'

echo '[PASS] image-history cleanup hermetic behavioural fixture'
