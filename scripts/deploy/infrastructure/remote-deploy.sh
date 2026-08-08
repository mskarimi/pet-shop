#!/usr/bin/env bash
set -Eeuo pipefail

root=/opt/pet-shop-infrastructure
environment="$root/.env.runtime"
compose=(sudo docker compose --env-file "$environment" -f "$root/compose.yml")
getenv() { python3 "$root/dotenv.py" --file "$environment" --get "$1"; }
infra_ip="$(getenv INFRASTRUCTURE_VPS_PRIVATE_IP)"
application_ip="$(getenv APPLICATION_VPS_PRIVATE_IP)"
admin_ip="$(getenv ADMIN_PUBLIC_IP)"
ssh_port="$(getenv INFRASTRUCTURE_VPS_SSH_PORT)"

ip -4 -o addr show | awk '{print $4}' | cut -d/ -f1 | grep -Fx "$infra_ip" >/dev/null || { echo '[BLOCKED] Infrastructure private IP is not assigned to this host' >&2; exit 1; }
client_ip="${SSH_CONNECTION%% *}"
if sudo ufw status | head -1 | grep -qx 'Status: inactive'; then
  [[ "$client_ip" == "$admin_ip" ]] || { echo '[BLOCKED] current SSH source does not match ADMIN_PUBLIC_IP; firewall not enabled' >&2; exit 1; }
  sudo ufw allow from "$admin_ip" to any port "$ssh_port" proto tcp >/dev/null
  sudo ufw default deny incoming >/dev/null
  sudo ufw default allow outgoing >/dev/null
  sudo ufw --force enable >/dev/null
fi
sudo ufw allow from "$application_ip" to "$infra_ip" port 5432 proto tcp >/dev/null
sudo ufw allow from "$application_ip" to "$infra_ip" port 9000 proto tcp >/dev/null

install -d -m 0700 "$root/runtime"
sed "s/{{APPLICATION_VPS_PRIVATE_IP}}/$application_ip/g" "$root/postgres/pg_hba.conf.template" >"$root/runtime/pg_hba.conf"
chmod 0600 "$root/runtime/pg_hba.conf" "$environment"
"${compose[@]}" config --quiet
"${compose[@]}" up -d postgres minio
for service in postgres minio; do
  for _ in $(seq 1 30); do
    container="$("${compose[@]}" ps -q "$service")"
    [[ -n "$container" ]] && [[ "$(sudo docker inspect --format '{{.State.Health.Status}}' "$container")" == healthy ]] && break
    sleep 2
  done
  [[ "$(sudo docker inspect --format '{{.State.Health.Status}}' "$("${compose[@]}" ps -q "$service")")" == healthy ]] || { echo "[BLOCKED] $service did not become healthy" >&2; exit 1; }
done
"${compose[@]}" exec -T postgres /bin/sh /usr/local/bin/reconcile-app-databases >/dev/null
"${compose[@]}" run --rm minio-init >/dev/null

postgres_container="$("${compose[@]}" ps -q postgres)"
[[ "$(sudo docker exec "$postgres_container" psql -U postgres -d postgres -Atqc 'SHOW server_version_num')" == 18* ]] || { echo '[BLOCKED] PostgreSQL is not major version 18' >&2; exit 1; }
for port in 5432 9000; do
  sudo ss -lnt | grep -F "$infra_ip:$port" >/dev/null && ! sudo ss -lnt | grep -E "(0\.0\.0\.0|\[::\]):$port" >/dev/null || { echo "[BLOCKED] port $port is not private-only" >&2; exit 1; }
done
sudo ss -lnt | grep -F '127.0.0.1:9001' >/dev/null || { echo '[BLOCKED] MinIO Console is not loopback-only' >&2; exit 1; }
! "${compose[@]}" config --services | grep -qx redis
! sudo docker ps --format '{{.Image}}' | grep -qi redis
echo '[PASS] infrastructure services are healthy, persistent, and private-only'
