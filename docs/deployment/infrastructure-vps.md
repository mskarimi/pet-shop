# Infrastructure VPS

This repository does not manage the infrastructure VPS with the application Compose project. It owns PostgreSQL, MinIO, Redis, and their data/backup lifecycle. Medusa uses Redis for production session storage through `projectConfig.redisUrl`.

## PostgreSQL

Create separate existing databases and least-privilege users for Medusa and Strapi. Set `listen_addresses` to the private/VPN interface, add exact Application-VPS private IP/CIDR entries to `pg_hba.conf`, use TLS where available, and firewall `5432` to the Application VPS plus limited administrator addresses only. Never expose `5432` broadly. Configure connection limits for both application pools and test URLs from the Application VPS before deployment.

Backup with `pg_dump --format=custom --dbname="$MEDUSA_DATABASE_URL" > medusa.dump` (repeat for Strapi). Restore only in a maintenance window using `pg_restore` against a deliberately selected target database; test restore and retention off-host.

## MinIO

Expose S3 API only to the Application VPS/private network. Keep Console on a separately authenticated/restricted infrastructure hostname; never proxy it through `/media`. Create `pet-shop-medusa` and `pet-shop-strapi`; grant each application credential only its required bucket operations. Public anonymous policy may allow GET/HEAD only for these buckets. Back up with versioning, replication, or `mc mirror` to a separate protected target; test restoration.

The application VPS accesses S3 through `MINIO_S3_ENDPOINT`; Nginx accesses its private host/port only to serve fixed public buckets. Both values must resolve over private/VPN networking.

## Redis

Run Redis on the private/VPN interface, require authentication, and firewall `6379` to the Application VPS only. Set `MEDUSA_REDIS_URL` to `redis://` or TLS `rediss://`; do not publish Redis through Nginx or add it to application Compose. Back up the Redis configuration and monitor memory/eviction, but PostgreSQL remains the durable commerce system of record.
