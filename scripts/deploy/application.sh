#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
component="${1:-full}"
mode="${2:-}"
if [[ "$component" == cleanup ]]; then
  if [[ $# -gt 2 || ( -n "$mode" && "$mode" != --apply ) ]]; then
    echo 'Usage: application.sh cleanup [--apply]' >&2
    exit 2
  fi
else
  case "$component" in full|backend|storefront|cms) ;; *) echo '[BLOCKED] deployment component'; echo 'Required for: full, backend, storefront, or cms deployment selection' >&2; exit 1 ;; esac
  case "$mode" in '') ;; --preflight-only) case "$component" in backend|cms|storefront) ;; *) echo '[BLOCKED] preflight-only target'; echo 'Required for: Backend, CMS, or Storefront canonical preflight' >&2; exit 1 ;; esac ;; *) echo '[BLOCKED] deployment mode'; echo 'Required for: omit mode or use backend, cms, or storefront --preflight-only' >&2; exit 1 ;; esac
fi
primary="${APPLICATION_ENV_FILE:-$root/.env.production}"
supplemental="${APPLICATION_ENV_SUPPLEMENT:-$root/.env.pro.backup.db}"
inputs=("$primary")
[[ -r "$primary" ]] || { echo '[BLOCKED] .env.production'; echo 'Required for: Application deployment inputs' >&2; exit 1; }
[[ -r "$supplemental" ]] && inputs+=("$supplemental")
if [[ "$component" != cleanup ]]; then
  node "$root/scripts/deploy/application/runtime-env.mjs" "${inputs[@]}"
fi

getenv() { node "$root/scripts/deploy/infrastructure/runtime-env.mjs" --get "$1" "$primary"; }
host="$(getenv APPLICATION_VPS_PUBLIC_HOST)"; user="$(getenv APPLICATION_VPS_SSH_USER)"; port="$(getenv APPLICATION_VPS_SSH_PORT)"
pems=()
while IFS= read -r pem; do pems+=("$pem"); done < <(find "$root" -maxdepth 1 -type f -name '*.pem' -print)
[[ ${#pems[@]} -eq 1 ]] || { echo '[BLOCKED] root PEM file'; echo 'Required for: strict Application VPS SSH authentication' >&2; exit 1; }
chmod 600 "${pems[0]}"
known_file="$(getenv VERIFIED_KNOWN_HOSTS_FILE 2>/dev/null || true)"
[[ -r "$known_file" ]] || known_file="$HOME/.ssh/known_hosts"
(ssh-keygen -F "$host" -f "$known_file" >/dev/null 2>&1 || ssh-keygen -F "[$host]:$port" -f "$known_file" >/dev/null 2>&1) || { echo '[BLOCKED] verified SSH host key'; echo 'Required for: strict Application VPS SSH authentication' >&2; exit 1; }

control_path="/tmp/pet-shop-application-$$.sock"
cleanup() { ssh -i "${pems[0]}" -p "$port" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$known_file" -o ControlPath="$control_path" -O exit "$user@$host" >/dev/null 2>&1 || true; rm -f "$control_path"; }
trap cleanup EXIT
ssh_options=(-i "${pems[0]}" -p "$port" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$known_file" -o ControlMaster=auto -o ControlPersist=120 -o ControlPath="$control_path")
connected=false
for attempt in 1 2 3; do
  # ConnectTimeout does not cover an SSH server that accepts TCP then stalls
  # before sending its banner (for example, transient MaxStartups pressure).
  # Preserve strict host verification while bounding each pre-auth attempt.
  if perl -e 'alarm shift; exec @ARGV' 20 ssh -MNf -i "${pems[0]}" -p "$port" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$known_file" -o ConnectTimeout=15 -o ControlMaster=yes -o ControlPath="$control_path" "$user@$host"; then connected=true; break; fi
  echo "[WARN] strict SSH ControlMaster attempt $attempt failed; retrying" >&2
  [[ "$attempt" -eq 3 ]] || sleep "$((attempt * 5))"
done
$connected || { echo '[BLOCKED] strict SSH ControlMaster connection'; echo 'Required for: Application VPS deployment' >&2; exit 1; }

if [[ "$component" == cleanup ]]; then
  remote_root=/opt/pet-shop-application
  ssh "${ssh_options[@]}" "$user@$host" "sudo -n env PETSHOP_CLEANUP_COMMON_FILE=$remote_root/repository/scripts/deploy/application/remote/common.sh PETSHOP_RUNTIME_ENV_FILE=$remote_root/runtime/.env.runtime bash -s -- --unused $mode" \
    <"$root/scripts/deploy/application/maintenance/cleanup.sh"
  exit 0
fi

if [[ "$mode" == --preflight-only ]]; then
  configured_ref="$(getenv DEPLOYMENT_GIT_REF 2>/dev/null || getenv DEPLOYMENT_GIT_COMMIT 2>/dev/null || getenv DEPLOYMENT_GIT_BRANCH 2>/dev/null || true)"
  [[ -n "$configured_ref" ]] || { echo '[BLOCKED] immutable deployment ref'; echo 'Required for: read-only Application source/ref preflight' >&2; exit 1; }
  expected_commit="$(git -C "$root" rev-parse --verify --end-of-options "${configured_ref}^{commit}" 2>/dev/null)" || {
    echo '[BLOCKED] immutable deployment ref'
    echo 'Required for: a locally resolvable immutable Application source commit' >&2
    exit 1
  }
  [[ "$expected_commit" =~ ^[0-9a-f]{40}$ ]] || { echo '[BLOCKED] immutable deployment ref'; echo 'Required for: a full Application source commit' >&2; exit 1; }
  ssh "${ssh_options[@]}" "$user@$host" "sudo bash -s -- '$component' '$expected_commit'" <"$root/scripts/deploy/application/remote-preflight.sh"
  exit $?
fi

bundle="$(mktemp -d)"; trap 'rm -rf "$bundle"; cleanup' EXIT
install -d "$bundle/scripts/deploy/application/remote" "$bundle/docker/nginx/templates" "$bundle/docker/nginx" "$bundle/apps"
cp "$root/compose.production.yml" "$bundle/"
cp "$root/scripts/deploy/application/remote-deploy.sh" "$bundle/remote-deploy.sh"
cp "$root/scripts/deploy/shared/dotenv.py" "$bundle/dotenv.py"
cp "$root/docker/nginx/nginx.conf" "$root/docker/nginx/csp-reports.js" "$root/docker/nginx/proxy_params" "$bundle/docker/nginx/"
cp "$root/docker/nginx/templates/"*.template "$bundle/docker/nginx/templates/"
cp "$root/scripts/deploy/application/remote/"{common.sh,verify-remote-services.sh,health-check.sh,migrate-backend.sh,migrate-cms.sh} "$bundle/scripts/deploy/application/remote/"
# Never stage an operator-owned complete dotenv file on the VPS. The remote
# workflow receives only a short-lived deployment-control subset and the
# separately minimized Application runtime bundle.
node "$root/scripts/deploy/application/runtime-env.mjs" --render-control "${inputs[@]}" >"$bundle/input-control"
chmod 0600 "$bundle/input-control"
node "$root/scripts/deploy/application/runtime-env.mjs" --render "${inputs[@]}" >"$bundle/runtime"
chmod 0600 "$bundle/runtime"
COPYFILE_DISABLE=1 tar -C "$bundle" -czf - . | ssh "${ssh_options[@]}" "$user@$host" "sudo install -d -m 0700 /opt/pet-shop-application/staging && sudo tar -xzf - -C /opt/pet-shop-application/staging && sudo bash /opt/pet-shop-application/staging/remote-deploy.sh '$component' '$mode'"
