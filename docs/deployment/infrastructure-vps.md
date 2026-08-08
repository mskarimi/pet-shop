# Infrastructure VPS

This host runs only PostgreSQL 18 and MinIO. It never receives the application repository, application containers, Nginx, or Redis.

## Deploy

Provide all infrastructure and SSH values in the immutable local `.env.production`, place exactly one PEM in the repository root, ensure the target host key is already trusted, then run:

```sh
pnpm deploy:infrastructure
```

The current transition may also read the ignored `.env.pro.backup.db` as a supplemental immutable source. Future deployments need only `.env.production`; see `docker/infrastructure/.env.production.example` for nonsecret variable names. The deployer copies a minimal `/opt/pet-shop-infrastructure/.env.runtime` with mode `0600`; it does not transfer application/GitHub secrets.

It requires `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD` in addition to the database and application MinIO credentials. It refuses untrusted SSH hosts, missing values, a private IP not assigned to the target, or an unsafe initial firewall source.

## Network and data contract

- PostgreSQL binds only to `INFRASTRUCTURE_VPS_PRIVATE_IP:5432`; HBA and UFW permit only `APPLICATION_VPS_PRIVATE_IP` using SCRAM.
- MinIO API binds only to `INFRASTRUCTURE_VPS_PRIVATE_IP:9000`; the Console binds only to `127.0.0.1:9001`. UFW permits the API only from the Application VPS.
- On a fresh UFW host, the deployer first permits `ADMIN_PUBLIC_IP` on the configured SSH port, verifies it matches the current SSH source, then enables deny-incoming rules. Existing UFW policy is extended, never reset.
- Named Docker volumes preserve PostgreSQL and MinIO data across container recreation and reboot. Deployment never drops databases/roles, deletes buckets, or removes volumes.
- Database names are derived from `MEDUSA_DATABASE_URL` and `STRAPI_DATABASE_URL`; separate non-superuser roles own only their respective databases.
- `quay.io/minio/mc` creates the fixed Medusa/Strapi buckets idempotently, assigns bucket-scoped credentials, and preserves the existing GET/HEAD-only anonymous download policy for those two media buckets. It never grants anonymous writes or makes arbitrary buckets public.

Redis is deliberately absent. The current Application-VPS Compose still expects an external Redis URL for Medusa; resolve that separate application-runtime dependency before deploying the Application VPS rather than adding Redis to this host.
