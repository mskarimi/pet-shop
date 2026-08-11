#!/usr/bin/env bash
# Hermetic behavioural coverage for cleanup.sh --image-history.  Docker is a
# fixture-driven executable on PATH; this test never connects to a daemon.
set -Eeuo pipefail

# These two entry points let the reporting contract below prove that a setup or
# assertion failure cannot accidentally emit the final success marker.
case "${FIXTURE_SELF_TEST:-}" in
  setup-fail) exit 91 ;;
  assertion-fail) echo '[FAIL] intentional assertion failure' >&2; exit 92 ;;
esac

if ((BASH_VERSINFO[0] < 4)); then
  echo '[SKIP] image-history fixture requires Bash 4+'
  exit 0
fi

root="$(cd "$(dirname "$0")/../../../.." && pwd)"
cleanup="$root/scripts/deploy/application/maintenance/cleanup.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"

# bash:5.2 is intentionally tiny and its BusyBox date lacks GNU -d parsing.
# The production contract is GNU date; this hermetic shim models only the
# fixture's ISO-8601 timestamps and rejects malformed values.
cat >"$tmp/bin/date" <<'DATE'
#!/usr/bin/env bash
set -Eeuo pipefail
[[ "${1:-}" == -d && "${3:-}" == +%s && "${2:-}" =~ ^2026-01-([0-9]{2})T00:00:00Z$ ]] || exit 1
printf '%s\n' "$((10#${BASH_REMATCH[1]}))"
DATE
chmod +x "$tmp/bin/date"

image_id() {
  local character=$1 body
  printf -v body '%*s' 64 ''
  body=${body// /$character}
  printf 'sha256:%s' "$body"
}

readonly ID_CURRENT="$(image_id c)" ID_NEW="$(image_id 9)" ID_OLD1="$(image_id a)"
readonly ID_OLD2="$(image_id b)" ID_SHARED="$(image_id d)" ID_UTILITY="$(image_id e)"
readonly ID_TIE_A="$(image_id f)" ID_TIE_B="$(image_id 1)" ID_LIVE="$(image_id 2)"

cat >"$tmp/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
set -Eeuo pipefail
db=${MOCK_DOCKER_DB:?}; refs=${MOCK_DOCKER_REFS:?}; log=${MOCK_DOCKER_LOG:?}
state=${MOCK_DOCKER_STATE:?}; mode=${MOCK_DOCKER_MODE:-ok}; race_id=${MOCK_DOCKER_RACE_ID:-}
record() { printf '%s\n' "$*" >>"$log"; }
lookup() { awk -F'|' -v q="$1" '$1":"$2==q || $3==q {print; exit}' "$db"; }
count_event() { local file="$state.$1" n=0; [[ -r "$file" ]] && n=$(cat "$file"); n=$((n + 1)); printf '%s\n' "$n" >"$file"; printf '%s' "$n"; }
mutate_for_race() {
  local count=$1
  [[ "$count" -eq 2 && -n "$race_id" ]] || return 0
  case "$mode" in
    gain-running-ref) printf 'race-running|%s\n' "$race_id" >>"$refs" ;;
    gain-stopped-ref) printf 'race-stopped|%s\n' "$race_id" >>"$refs" ;;
    gain-non-target) printf 'nginx|latest|%s|2026-01-01T00:00:00Z|10\n' "$race_id" >>"$db" ;;
    becomes-fallback) awk -F'|' '$2 != "source-new"' "$db" >"$db.next"; mv "$db.next" "$db" ;;
    disappears) awk -F'|' -v q="$race_id" '$3 != q' "$db" >"$db.next"; mv "$db.next" "$db" ;;
    inspect-fails) : ;;
  esac
}
case "$1 ${2:-}" in
  'ps -aq')
    ps_number="$(count_event ps)"; record "ps -aq #$ps_number"
    # The second container scan is apply-time revalidation.  Mutating before
    # it proves the fresh snapshot, not preview state, controls deletion.
    [[ "$ps_number" -eq 2 ]] && mutate_for_race 2
    cut -d'|' -f1 "$refs"
    ;;
  'inspect --format')
    record "inspect $4"
    [[ "$mode" != container-inspect-fails ]] || exit 71
    line=$(awk -F'|' -v q="$4" '$1==q {print; exit}' "$refs")
    [[ -n "$line" ]] || exit 72
    if [[ "$mode" == container-invalid-id ]]; then printf 'sha256:truncated\n'; else printf '%s\n' "${line#*|}"; fi
    ;;
  'image ls')
    record 'image ls'
    case "$mode" in
      image-list-fails) exit 73 ;;
      image-list-partial-fails) head -n 1 "$db" | awk -F'|' '{printf "%s\t%s\t%s\n",$1,$2,$3}'; exit 74 ;;
    esac
    list_number="$(count_event image-list)"; record "image ls #$list_number"
    case "$mode" in gain-running-ref|gain-stopped-ref) ;; *) mutate_for_race "$list_number" ;; esac
    if [[ "$mode" == malformed-row ]]; then printf 'malformed-row\n'; exit 0; fi
    if [[ "$mode" == trailing-delimiter ]]; then awk -F'|' 'NF {printf "%s\t%s\t%s\t\n",$1,$2,$3; exit}' "$db"; exit 0; fi
    awk -F'|' 'NF {printf "%s\t%s\t%s\n",$1,$2,$3}' "$db"
    ;;
  'image inspect')
    format=$4; q=$5; record "image inspect $format $q"
    if [[ "$mode" == inspect-fails && "$q" == "$race_id" && -r "$state.image-list" && "$(cat "$state.image-list")" -ge 2 ]]; then exit 75; fi
    line=$(lookup "$q")
    [[ -n "$line" ]] || exit 76
    IFS='|' read -r repo tag id created size <<<"$line"
    case "$format" in
      '{{.Id}}') [[ "$mode" != image-id-mismatch ]] || { printf 'sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff\n'; exit 0; }; printf '%s\n' "$id" ;;
      '{{.Created}}') printf '%s\n' "$created" ;;
      '{{.Size}}') [[ "$mode" != size-unknown ]] || exit 77; printf '%s\n' "$size" ;;
      *) exit 78 ;;
    esac
    ;;
  'image rm')
    [[ "${3:-}" != -f ]] || exit 79
    id=$3; record "image rm $id"
    awk -F'|' -v q="$id" '$3 != q' "$db" >"$db.next"; mv "$db.next" "$db"
    ;;
  *) record "unexpected $*"; exit 80 ;;
esac
DOCKER
chmod +x "$tmp/bin/docker"

run_case() {
  local name=$1 apply=$2 images=$3 refs=${4:-} mode=${5:-ok} race_id=${6:-}
  printf '%b\n' "$images" >"$tmp/$name.images"
  printf '%b\n' "$refs" >"$tmp/$name.refs"
  : >"$tmp/$name.log"; : >"$tmp/$name.state"
  local -a command=(bash "$cleanup" --image-history)
  [[ -n "$apply" ]] && command+=("$apply")
  # Expected blocked cleanup commands are test data.  The if-condition keeps
  # errexit and ERR trapping active for every other harness operation.
  if PATH="$tmp/bin:$PATH" MOCK_DOCKER_DB="$tmp/$name.images" MOCK_DOCKER_REFS="$tmp/$name.refs" MOCK_DOCKER_LOG="$tmp/$name.log" MOCK_DOCKER_STATE="$tmp/$name.state" MOCK_DOCKER_MODE="$mode" MOCK_DOCKER_RACE_ID="$race_id" PETSHOP_DEPLOY_LOCK_FILE="$tmp/$name.lock" "${command[@]}" >"$tmp/$name.out" 2>"$tmp/$name.err"; then
    RUN_STATUS=0
  else
    RUN_STATUS=$?
  fi
}
assert_has() { grep -Fq "$2" "$1" || { echo "[FAIL] expected $2 in $1" >&2; cat "$1" >&2; log_file="${1%.out}.log"; [[ -r "$log_file" ]] && cat "$log_file" >&2; exit 1; }; }
assert_not_has() { ! grep -Fq "$2" "$1" || { echo "[FAIL] did not expect $2 in $1" >&2; exit 1; }; }
assert_status() { [[ "$RUN_STATUS" -eq "$1" ]] || { echo "[FAIL] expected cleanup status $1, got $RUN_STATUS" >&2; exit 1; }; }
assert_nonzero() { [[ "$RUN_STATUS" -ne 0 ]] || { echo '[FAIL] expected blocked cleanup status' >&2; exit 1; }; }
assert_rm_count() { [[ "$(grep -c '^image rm ' "$1" || true)" -eq "$2" ]] || { echo "[FAIL] unexpected removal count in $1" >&2; exit 1; }; }
assert_no_unsafe_command() { ! grep -Eq '(^| )(system prune|image prune|container prune|volume prune|network prune|builder prune|buildx prune|image rm -f)( |$)' "$1" || { echo "[FAIL] unsafe Docker command in $1" >&2; exit 1; }; }

# A referenced current image and the newest unreferenced source generation are
# kept; only older source history is a candidate.  This also proves dry-run is
# non-mutating and a running reference is protected.
images=$"pet-shop-backend|source-current|$ID_CURRENT|2026-01-04T00:00:00Z|10\npet-shop-backend|source-new|$ID_NEW|2026-01-03T00:00:00Z|10\npet-shop-backend|source-old1|$ID_OLD1|2026-01-02T00:00:00Z|10\npet-shop-backend|source-old2|$ID_OLD2|2026-01-01T00:00:00Z|10"
run_case baseline '' "$images" "running|$ID_CURRENT"
assert_status 0
assert_has "$tmp/baseline.out" "source-current|$ID_CURRENT|2026-01-04T00:00:00Z|running|KEEP_CONTAINER_REFERENCE"
assert_has "$tmp/baseline.out" "source-new|$ID_NEW|2026-01-03T00:00:00Z|-|KEEP_HISTORICAL_FALLBACK"
assert_has "$tmp/baseline.out" "source-old1|$ID_OLD1|2026-01-02T00:00:00Z|-|DELETE_OBSOLETE_HISTORY"
assert_rm_count "$tmp/baseline.log" 0

# The exact immutable ID is removed once during apply, never with force.
run_case apply --apply "$images" "stopped-migration|$ID_CURRENT"
assert_status 0; assert_rm_count "$tmp/apply.log" 2
assert_has "$tmp/apply.log" "image rm $ID_OLD1"; assert_has "$tmp/apply.log" "image rm $ID_OLD2"
assert_no_unsafe_command "$tmp/apply.log"

# Equal newest creation timestamps intentionally retain every tied fallback.
ties=$"pet-shop-storefront|source-live|$ID_LIVE|2026-01-04T00:00:00Z|10\npet-shop-storefront|source-a|$ID_TIE_A|2026-01-03T00:00:00Z|10\npet-shop-storefront|source-b|$ID_TIE_B|2026-01-03T00:00:00Z|10\npet-shop-storefront|source-old|$ID_OLD1|2026-01-01T00:00:00Z|10"
run_case ties '' "$ties" "running|$ID_LIVE"
assert_status 0; assert_has "$tmp/ties.out" "source-a|$ID_TIE_A|2026-01-03T00:00:00Z|-|KEEP_HISTORICAL_FALLBACK"; assert_has "$tmp/ties.out" "source-b|$ID_TIE_B|2026-01-03T00:00:00Z|-|KEEP_HISTORICAL_FALLBACK"

# Stopped references, shared-ID global keeps, non-target aliases, and a shared
# deletion-safe ID all exercise global image-ID (rather than tag) decisions.
shared_keep=$"pet-shop-backend|source-old|$ID_SHARED|2026-01-01T00:00:00Z|10\npet-shop-storefront|source-current|$ID_SHARED|2026-01-01T00:00:00Z|10\npet-shop-storefront|source-new|$ID_NEW|2026-01-02T00:00:00Z|10"
run_case shared_keep '' "$shared_keep" "stopped|$ID_SHARED"
assert_status 0; assert_has "$tmp/shared_keep.out" "KEEP_CONTAINER_REFERENCE"

utility=$"pet-shop-storefront|source-old|$ID_UTILITY|2026-01-01T00:00:00Z|10\nnginx|1.27|$ID_UTILITY|2026-01-01T00:00:00Z|10\npet-shop-storefront|source-new|$ID_NEW|2026-01-02T00:00:00Z|10"
run_case utility '' "$utility" ''
assert_status 0; assert_has "$tmp/utility.out" 'KEEP_NON_TARGET_TAG'

shared_delete=$"pet-shop-backend|source-old|$ID_OLD1|2026-01-01T00:00:00Z|10\npet-shop-backend|source-new|$ID_NEW|2026-01-02T00:00:00Z|10\npet-shop-cms|source-old|$ID_OLD1|2026-01-01T00:00:00Z|10\npet-shop-cms|source-new|$ID_CURRENT|2026-01-02T00:00:00Z|10"
run_case shared_delete --apply "$shared_delete" ''
assert_status 0; assert_rm_count "$tmp/shared_delete.log" 1; assert_has "$tmp/shared_delete.log" "image rm $ID_OLD1"

# Complete inventory and immutable container reference failures must block, not
# turn into empty state.  Each expected non-zero status is explicitly asserted.
run_case list_failure '' "$images" '' image-list-fails; assert_nonzero; assert_has "$tmp/list_failure.err" '[BLOCKED] incomplete Docker image inventory'
run_case partial_failure '' "$images" '' image-list-partial-fails; assert_nonzero; assert_has "$tmp/partial_failure.err" '[BLOCKED] incomplete Docker image inventory'
run_case malformed_row '' "$images" '' malformed-row; assert_nonzero; assert_has "$tmp/malformed_row.err" '[BLOCKED] incomplete Docker image inventory'
run_case trailing_delimiter '' "$images" '' trailing-delimiter; assert_nonzero; assert_has "$tmp/trailing_delimiter.err" '[BLOCKED] incomplete Docker image inventory'
invalid_id="pet-shop-backend|source-old|sha256:short|2026-01-01T00:00:00Z|10"
run_case invalid_id '' "$invalid_id" ''; assert_nonzero; assert_has "$tmp/invalid_id.err" '[BLOCKED] incomplete Docker image inventory'
run_case image_id_mismatch '' "$images" '' image-id-mismatch; assert_nonzero; assert_has "$tmp/image_id_mismatch.err" 'inconsistent immutable image ID'
run_case container_inspect '' "$images" "running|$ID_CURRENT" container-inspect-fails; assert_nonzero; assert_has "$tmp/container_inspect.err" 'unable to resolve immutable image ID'
run_case container_id '' "$images" "running|$ID_CURRENT" container-invalid-id; assert_nonzero; assert_has "$tmp/container_id.err" 'incomplete container image-reference inventory'

# A parse failure blocks only that repository and prevents its old source tag
# from becoming a deletion candidate.  Unknown size is visible, never zero.
bad_time="pet-shop-cms|source-new|$ID_NEW|not-a-time|10\npet-shop-cms|source-old|$ID_OLD1|2026-01-01T00:00:00Z|10"
run_case bad_time '' "$bad_time" ''; assert_status 0; assert_has "$tmp/bad_time.out" 'BLOCKED_REPOSITORY'; assert_not_has "$tmp/bad_time.out" "source-old|$ID_OLD1|2026-01-01T00:00:00Z|-|DELETE_OBSOLETE_HISTORY"
run_case unknown_size '' "$images" "running|$ID_CURRENT" size-unknown; assert_status 0; assert_has "$tmp/unknown_size.out" 'Estimated_reclaimable_logical_bytes=UNKNOWN'; assert_not_has "$tmp/unknown_size.out" 'Estimated_reclaimable_logical_bytes=0'

# Each apply race refreshes the whole Docker view before exact-ID removal and
# safely skips the stale candidate.  No command failure or changed state may
# turn into a forced delete.
for race in gain-running-ref gain-stopped-ref gain-non-target becomes-fallback disappears inspect-fails; do
  run_case "race_$race" --apply "$images" "running|$ID_CURRENT" "$race" "$ID_OLD1"
  assert_status 0
  if [[ "$race" == inspect-fails ]]; then
    assert_has "$tmp/race_$race.err" "SKIP_CHANGED_STATE $ID_OLD1"
  else
    assert_has "$tmp/race_$race.out" "SKIP_CHANGED_STATE $ID_OLD1"
  fi
  assert_not_has "$tmp/race_$race.log" "image rm $ID_OLD1"
done

# Successful empty / non-source inventories are safe no-ops, including a
# repository with only a referenced image and multiple referenced aliases.
run_case empty '' '' ''; assert_status 0; assert_rm_count "$tmp/empty.log" 0
run_case only_referenced '' "pet-shop-cms|source-live|$ID_LIVE|2026-01-01T00:00:00Z|10" "running|$ID_LIVE"; assert_status 0; assert_has "$tmp/only_referenced.out" 'KEEP_CONTAINER_REFERENCE'
multiple_refs=$"pet-shop-backend|source-a|$ID_CURRENT|2026-01-03T00:00:00Z|10\npet-shop-backend|source-b|$ID_NEW|2026-01-02T00:00:00Z|10"
run_case multiple_refs '' "$multiple_refs" "running|$ID_CURRENT\nstopped|$ID_NEW"; assert_status 0; assert_has "$tmp/multiple_refs.out" 'KEEP_CONTAINER_REFERENCE'
run_case no_source '' "pet-shop-backend|latest|$ID_CURRENT|2026-01-01T00:00:00Z|10" ''; assert_status 0; assert_rm_count "$tmp/no_source.log" 0

# Reporting contract: child setup/assertion failures must be non-zero and lack
# the final marker.  This verifies traps and strict mode cannot mask failures.
for self_test in setup-fail assertion-fail; do
  if self_output="$(FIXTURE_SELF_TEST="$self_test" bash "$0" 2>&1)"; then self_status=0; else self_status=$?; fi
  [[ "$self_status" -ne 0 ]] || { echo "[FAIL] $self_test unexpectedly passed" >&2; exit 1; }
  [[ "$(grep -Fxc '[PASS] image-history cleanup behavioral fixture' <<<"$self_output" || true)" -eq 0 ]] || { echo "[FAIL] $self_test emitted PASS" >&2; exit 1; }
done

echo '[PASS] image-history cleanup behavioral fixture'
