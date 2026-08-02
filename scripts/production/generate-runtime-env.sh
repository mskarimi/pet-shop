#!/usr/bin/env bash
set -Eeuo pipefail

root=/opt/pet-shop-application
infrastructure="$root/.env.infrastructure"
production="$root/.env.production"
runtime="$root/.env.runtime"
tmp="$(mktemp "$root/.env.runtime.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
umask 077
for file in "$infrastructure" "$production"; do
  test -f "$file" || { echo "missing environment file: $file" >&2; exit 1; }
  awk -F= '/^[A-Za-z_][A-Za-z0-9_]*=/{key=$1; value=substr($0,length(key)+2); if (!length(value) || value ~ /^(CHANGE_ME|REPLACE_ME|placeholder)$/) exit 2; if (seen[key]++ && values[key] != value) exit 3; values[key]=value} END {for (key in values) print key "=" values[key]}' "$file" >>"$tmp" || { echo "invalid, empty, placeholder, or conflicting environment key" >&2; exit 1; }
done
sort -u "$tmp" >"$tmp.sorted"
mv "$tmp.sorted" "$tmp"
chmod 0600 "$tmp"
mv -f "$tmp" "$runtime"
echo "runtime environment generated"
