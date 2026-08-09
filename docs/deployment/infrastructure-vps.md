# Infrastructure VPS

This host runs PostgreSQL 18, MinIO, and the single private Redis instance required by Medusa. It never receives the application repository, application containers, or Nginx.

## Deploy

Provide all infrastructure and SSH values in the immutable local `.env.production`, place exactly one PEM in the repository root, ensure the target host key is already trusted, then run:

```sh
pnpm deploy:infrastructure
```

The current transition may also read the ignored `.env.pro.backup.db` as a supplemental immutable source. Future deployments need only `.env.production`; see `docker/infrastructure/.env.production.example` for nonsecret variable names. The deployer copies a minimal `/opt/pet-shop-infrastructure/.env.runtime` with mode `0600`; it does not transfer application/GitHub secrets.

It requires `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, and a stable `REDIS_PASSWORD` (at least 32 characters) in addition to the database and application MinIO credentials. It refuses untrusted SSH hosts, missing values, or a private IP not assigned to the target.

## Network and data contract

- PostgreSQL binds only to `INFRASTRUCTURE_VPS_PRIVATE_IP:5432`; HBA permits only `APPLICATION_VPS_PRIVATE_IP` using SCRAM.
- MinIO API binds only to `INFRASTRUCTURE_VPS_PRIVATE_IP:9000`; the Console binds only to `127.0.0.1:9001`.
- Redis uses the pinned official `redis:7.4.2-alpine` image, binds only to `INFRASTRUCTURE_VPS_PRIVATE_IP:6379`, requires authentication, persists AOF data in `redis-data`, uses `maxmemory-policy noeviction`, and receives a resource-derived 128/256 MiB maxmemory limit within a 192/384 MiB container limit. Its `maxclients` limit is 128 to accommodate Medusa server, Event, Workflow, and queue clients with conservative headroom.
- UFW is externally managed: deployment tooling only inspects it and never enables or changes it. See the canonical [deployment policy](policy.md).
- Named Docker volumes preserve PostgreSQL and MinIO data across container recreation and reboot. Deployment never drops databases/roles, deletes buckets, or removes volumes.
- Database names are derived from `MEDUSA_DATABASE_URL` and `STRAPI_DATABASE_URL`; separate non-superuser roles own only their respective databases.
- `quay.io/minio/mc` creates the fixed Medusa/Strapi buckets idempotently, assigns bucket-scoped credentials, and preserves the existing GET/HEAD-only anonymous download policy for those two media buckets. It never grants anonymous writes or makes arbitrary buckets public.

The Application VPS derives one protected `REDIS_URL` from `REDIS_PASSWORD` and the Infrastructure private IP. Medusa uses it for sessions, the Redis Event Module, and the Redis Workflow Engine Module; PostgreSQL advisory locking remains the default provider, and the optional Redis Caching Module is not enabled. The Application VPS runs no Redis server, container, or volume.
