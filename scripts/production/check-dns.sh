#!/usr/bin/env bash
set -Eeuo pipefail

expected_ip="${APPLICATION_VPS_PUBLIC_IP:?APPLICATION_VPS_PUBLIC_IP is required}"
for hostname in pawsland.ir www.pawsland.ir panel.pawsland.ir cms.pawsland.ir; do
  addresses="$(dig +short "$hostname" A | awk '/^[0-9]+(\.[0-9]+){3}$/ { print }' | sort -u)"
  [[ "$addresses" == "$expected_ip" ]] || { echo "$hostname=dns-mismatch" >&2; exit 1; }
  dig +noall +answer "$hostname" A
done
