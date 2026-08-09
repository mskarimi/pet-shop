#!/usr/bin/env bash
set -Eeuo pipefail
export COMPOSE_PARALLEL_LIMIT=1

root=/opt/pet-shop-infrastructure
environment="$root/.env.runtime"
compose=(sudo docker compose --env-file "$environment" -f "$root/compose.yml")
getenv() { python3 "$root/dotenv.py" --file "$environment" --get "$1"; }
infra_ip="$(getenv INFRASTRUCTURE_VPS_PRIVATE_IP)"
application_ip="$(getenv APPLICATION_VPS_PRIVATE_IP)"

ip -4 -o addr show | awk '{print $4}' | cut -d/ -f1 | grep -Fx "$infra_ip" >/dev/null || { echo '[BLOCKED] Infrastructure private IP is not assigned to this host' >&2; exit 1; }
ip route get "$application_ip" >/dev/null || { echo '[BLOCKED] Application VPS private route is unavailable' >&2; exit 1; }
if command -v ufw >/dev/null; then
  sudo ufw status verbose || true
  echo '[PASS] UFW state inspected; deployment does not own or change UFW'
else
  echo '[PASS] UFW is unavailable; deployment does not manage host firewalls'
fi

install -d -m 0700 "$root/runtime"
sed "s/{{APPLICATION_VPS_PRIVATE_IP}}/$application_ip/g" "$root/postgres/pg_hba.conf.template" >"$root/runtime/pg_hba.conf"
chmod 0644 "$root/runtime/pg_hba.conf"
chmod 0600 "$environment"
available_mem_mb="$(free -m | awk '/^Mem:/ {print $7}')"
available_disk_mb="$(df -Pm "$root" | awk 'NR==2 {print $4}')"
sudo docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' || true
[[ "$available_mem_mb" -ge 1024 ]] || { echo '[BLOCKED] available memory'; echo 'Required for: private Redis on the Infrastructure VPS (minimum 1024 MiB available)' >&2; exit 1; }
[[ "$available_disk_mb" -ge 4096 ]] || { echo '[BLOCKED] available disk'; echo 'Required for: persistent private Redis storage (minimum 4096 MiB available)' >&2; exit 1; }
if [[ "$available_mem_mb" -ge 2048 ]]; then
  redis_container_memory=384m
  redis_maxmemory=256mb
  redis_maxmemory_bytes=268435456
else
  redis_container_memory=192m
  redis_maxmemory=128mb
  redis_maxmemory_bytes=134217728
fi
redis_password="$(getenv REDIS_PASSWORD)"
{
  printf 'bind 0.0.0.0\n'
  printf 'protected-mode yes\n'
  printf 'port 6379\n'
  printf 'dir /data\n'
  printf 'appendonly yes\n'
  printf 'appendfsync everysec\n'
  printf 'save 900 1\n'
  printf 'maxmemory %s\n' "$redis_maxmemory"
  printf 'maxmemory-policy noeviction\n'
  printf 'maxclients 128\n'
  printf 'tcp-keepalive 300\n'
  printf 'requirepass %s\n' "$redis_password"
} >"$root/runtime/redis.conf"
chmod 0600 "$root/runtime/redis.conf"
# The official Redis image runs as its unprivileged redis user. Keep the
# credential-bearing configuration owner-readable only, rather than widening
# its mode for the container.
chown 999:999 "$root/runtime/redis.conf"
printf "REDIS_CONTAINER_MEMORY='%s'\n" "$redis_container_memory" >>"$environment"
echo '[PASS] resource preflight permits constrained private Redis provisioning'
"${compose[@]}" config --quiet
"${compose[@]}" up -d postgres minio
wait_healthy() {
  local service=$1 container=""
  for _ in $(seq 1 20); do
    container="$("${compose[@]}" ps -q "$service")"
    [[ -n "$container" ]] && [[ "$(sudo docker inspect --format '{{.State.Health.Status}}' "$container")" == healthy ]] && return 0
    sleep 3
  done
  echo "[BLOCKED] $service did not become healthy" >&2
  return 1
}
wait_healthy postgres
wait_healthy minio
"${compose[@]}" exec -T postgres /bin/sh /usr/local/bin/reconcile-app-databases >/dev/null
"${compose[@]}" run --rm minio-init >/dev/null
"${compose[@]}" up -d redis
wait_healthy redis

postgres_container="$("${compose[@]}" ps -q postgres)"
minio_container="$("${compose[@]}" ps -q minio)"
redis_container="$("${compose[@]}" ps -q redis)"
[[ "$(sudo docker exec "$postgres_container" psql -U postgres -d postgres -Atqc 'SHOW server_version_num')" == 18* ]] || { echo '[BLOCKED] PostgreSQL is not major version 18' >&2; exit 1; }
sudo env REDISCLI_AUTH="$redis_password" docker exec -e REDISCLI_AUTH "$redis_container" redis-cli --no-auth-warning ping | grep -qx PONG || { echo '[BLOCKED] authenticated Redis health check failed' >&2; exit 1; }
sudo env REDISCLI_AUTH="$redis_password" docker exec -e REDISCLI_AUTH "$redis_container" redis-cli --no-auth-warning CONFIG GET maxmemory-policy | tail -n 1 | grep -qx noeviction || { echo '[BLOCKED] Redis maxmemory-policy is not noeviction' >&2; exit 1; }
sudo env REDISCLI_AUTH="$redis_password" docker exec -e REDISCLI_AUTH "$redis_container" redis-cli --no-auth-warning CONFIG GET appendonly | tail -n 1 | grep -qx yes || { echo '[BLOCKED] Redis AOF persistence is not active' >&2; exit 1; }
sudo env REDISCLI_AUTH="$redis_password" docker exec -e REDISCLI_AUTH "$redis_container" redis-cli --no-auth-warning CONFIG GET maxmemory | tail -n 1 | grep -qx "$redis_maxmemory_bytes" || { echo '[BLOCKED] Redis maxmemory does not match the resource-derived profile' >&2; exit 1; }
sudo env REDISCLI_AUTH="$redis_password" docker exec -e REDISCLI_AUTH "$redis_container" redis-cli --no-auth-warning CONFIG GET maxclients | tail -n 1 | grep -qx 128 || { echo '[BLOCKED] Redis maxclients is not 128' >&2; exit 1; }
echo "[PASS] Redis constrained limits verified (${redis_container_memory} container limit; ${redis_maxmemory}; maxclients=128)"
for port in 5432 9000 6379; do
  sudo ss -lnt | grep -F "$infra_ip:$port" >/dev/null && ! sudo ss -lnt | grep -E "(0\.0\.0\.0|\[::\]):$port" >/dev/null || { echo "[BLOCKED] port $port is not private-only" >&2; exit 1; }
done
sudo ss -lnt | grep -F '127.0.0.1:9001' >/dev/null || { echo '[BLOCKED] MinIO Console is not loopback-only' >&2; exit 1; }
for container in "$postgres_container" "$minio_container" "$redis_container"; do
  ! sudo docker inspect --format '{{range $port, $bindings := .HostConfig.PortBindings}}{{range $bindings}}{{$port}}={{.HostIp}}:{{.HostPort}} {{end}}{{end}}' "$container" | grep -E '=(0\.0\.0\.0|::):' >/dev/null || { echo '[BLOCKED] sensitive Docker port is publicly published' >&2; exit 1; }
done
"${compose[@]}" config --services | grep -qx redis || { echo '[BLOCKED] Redis is not part of Infrastructure Compose' >&2; exit 1; }
sudo docker inspect --format '{{range .Mounts}}{{.Name}} {{end}}' "$redis_container" | grep -q redis-data || { echo '[BLOCKED] Redis persistent volume is missing' >&2; exit 1; }
echo '[PASS] infrastructure PostgreSQL, MinIO, and constrained private Redis are healthy and persistent'
