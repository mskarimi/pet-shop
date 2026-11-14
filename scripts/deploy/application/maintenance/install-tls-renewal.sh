#!/usr/bin/env bash
# Run on Application only, from the reviewed maintenance artifact directory.
set -Eeuo pipefail
source_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
enable=false
case "${1:-}" in '') ;; --enable) enable=true ;; *) echo 'Usage: install-tls-renewal.sh [--enable]' >&2; exit 2 ;; esac
[[ "$(id -u)" == 0 ]] || { echo 'Run as root on Application' >&2; exit 1; }
root=/opt/pet-shop-application
[[ -f "$root/runtime/.env.runtime" ]] || { echo 'Existing Application runtime required' >&2; exit 1; }
reader="$source_dir/dotenv.py"
[[ -f "$reader" ]] || reader="$source_dir/../../shared/dotenv.py"
[[ -f "$reader" ]] || { echo 'Reviewed literal dotenv reader missing' >&2; exit 1; }
# Verify the reviewed units before replacing any live units.
systemd-analyze verify "$source_dir/systemd/pet-shop-tls-renewal.service" "$source_dir/systemd/pet-shop-tls-renewal.timer"
exec 9>"$root/deploy.lock"
flock -n 9 || { echo 'Application deployment busy; retry later' >&2; exit 75; }
install -d -m 0700 "$root/maintenance/tls"
install -m 0700 "$source_dir/renew-tls.py" "$root/maintenance/tls/renew-tls.py"
install -m 0600 "$reader" "$root/maintenance/tls/dotenv.py"
install -m 0644 "$source_dir/systemd/pet-shop-tls-renewal.service" /etc/systemd/system/pet-shop-tls-renewal.service
install -m 0644 "$source_dir/systemd/pet-shop-tls-renewal.timer" /etc/systemd/system/pet-shop-tls-renewal.timer
systemctl daemon-reload
if "$enable"; then
  systemctl enable --now pet-shop-tls-renewal.timer
fi
echo 'TLS maintenance installed; timer activation requires --enable after successful renewal/verification'
