#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
primary="${INFRASTRUCTURE_ENV_FILE:-$root/.env.production}"
supplemental="${INFRASTRUCTURE_ENV_SUPPLEMENT:-$root/.env.pro.backup.db}"
runtime="$(mktemp)"
bundle="$(mktemp -d)"
control_path="/tmp/pet-shop-infrastructure-$$.sock"
pems=()
cleanup() {
  if [[ -n "${host:-}" && -n "${user:-}" && -n "${port:-}" && -n "${known_file:-}" && ${#pems[@]} -eq 1 ]]; then
    ssh -i "${pems[0]}" -p "$port" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$known_file" -o ControlPath="$control_path" -O exit "$user@$host" >/dev/null 2>&1 || true
  fi
  rm -f "$runtime" "$control_path"
  rm -rf "$bundle"
}
trap cleanup EXIT

[[ -r "$primary" ]] || { echo '[BLOCKED] .env.production is unreadable' >&2; exit 1; }
inputs=("$primary")
[[ -r "$supplemental" ]] && inputs+=("$supplemental")
if ! node "$root/scripts/deploy/infrastructure/runtime-env.mjs" "${inputs[@]}" >"$runtime"; then
  echo '[BLOCKED] infrastructure runtime input validation failed' >&2
  exit 1
fi
chmod 0600 "$runtime"
read_primary() { node "$root/scripts/deploy/infrastructure/runtime-env.mjs" --get "$1" "$primary"; }
host="$(read_primary INFRASTRUCTURE_VPS_PUBLIC_HOST)"
user="$(read_primary INFRASTRUCTURE_VPS_SSH_USER)"
port="$(read_primary INFRASTRUCTURE_VPS_SSH_PORT)"
shopt -s nullglob
pems=("$root"/*.pem)
[[ ${#pems[@]} == 1 ]] || { echo '[BLOCKED] exactly one root PEM file is required' >&2; exit 1; }
chmod 600 "${pems[0]}"
known_file="$(node "$root/scripts/deploy/infrastructure/runtime-env.mjs" --get VERIFIED_KNOWN_HOSTS_FILE "$primary" 2>/dev/null || true)"
[[ -r "$known_file" ]] || known_file="/Users/sadegh/.ssh/known_hosts"
(ssh-keygen -F "$host" -f "$known_file" >/dev/null 2>&1 || ssh-keygen -F "[$host]:$port" -f "$known_file" >/dev/null 2>&1) || { echo '[BLOCKED] no verified SSH host key is registered' >&2; exit 1; }
ssh_options=(-i "${pems[0]}" -p "$port" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$known_file" -o ControlMaster=auto -o ControlPersist=120 -o ControlPath="$control_path")
connected=false
for attempt in 1 2 3; do
  # Bound a pre-authentication banner stall caused by transient MaxStartups
  # pressure without weakening strict host-key verification.
  if perl -e 'alarm shift; exec @ARGV' 20 ssh -MNf -i "${pems[0]}" -p "$port" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$known_file" -o ConnectTimeout=15 -o ControlMaster=yes -o ControlPath="$control_path" "$user@$host"; then
    connected=true
    break
  fi
  echo "[WARN] strict SSH ControlMaster attempt $attempt failed; retrying" >&2
  [[ "$attempt" -eq 3 ]] || sleep "$((attempt * 5))"
done
$connected || { echo '[BLOCKED] unable to establish strict SSH ControlMaster connection' >&2; exit 1; }
ssh "${ssh_options[@]}" "$user@$host" 'sudo -n true; command -v docker >/dev/null; sudo docker compose version >/dev/null; echo "[PASS] remote Docker and sudo available"'

install -d "$bundle/postgres" "$bundle/minio"
cp "$root/docker/infrastructure/compose.yml" "$bundle/compose.yml"
cp "$root/docker/infrastructure/postgres/pg_hba.conf.template" "$bundle/postgres/"
cp "$root/docker/infrastructure/postgres/reconcile.sh" "$bundle/postgres/"
cp "$root/docker/infrastructure/minio/initialize.sh" "$bundle/minio/"
cp "$root/scripts/deploy/shared/dotenv.py" "$bundle/dotenv.py"
cp "$root/scripts/deploy/infrastructure/remote-deploy.sh" "$bundle/remote-deploy.sh"
cp "$runtime" "$bundle/.env.runtime"
tar -C "$bundle" -czf - . | ssh "${ssh_options[@]}" "$user@$host" 'sudo install -d -m 0700 /opt/pet-shop-infrastructure && sudo tar -xzf - -C /opt/pet-shop-infrastructure && sudo chmod 0600 /opt/pet-shop-infrastructure/.env.runtime && sudo bash /opt/pet-shop-infrastructure/remote-deploy.sh'
