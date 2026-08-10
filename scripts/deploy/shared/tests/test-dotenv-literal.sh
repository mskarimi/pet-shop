#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
fixture="$root/tests/dotenv-literal.fixture"
expected='redis://:dollar$bang!hash#amp&paren()backslash\percent%20space value@127.0.0.1:6379'
actual="$(python3 "$root/dotenv.py" --file "$fixture" --get REDIS_URL)"
[[ "$actual" == "$expected" ]] || { echo "literal dotenv fixture failed" >&2; exit 1; }
python3 "$root/dotenv.py" --file "$fixture" --get MISSING >/dev/null 2>&1 && {
  echo "missing dotenv key was accepted" >&2; exit 1;
}
echo "literal dotenv fixture passed"
