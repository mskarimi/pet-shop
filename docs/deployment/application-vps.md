# Application VPS

Run `pnpm deploy:application` from the repository root with immutable local deployment inputs. It uses strict SSH and creates `/opt/pet-shop-application/.env.runtime` remotely with only application runtime values; it never copies `DEPLOYMENT_GIT_REPOSITORY` there. Only Nginx publishes `80` and `443`; storefront (`8000`), Medusa (`9000`), and Strapi (`1337`) use `expose` on `pet-shop-app-network`.

## Topology

```txt
Internet -> Nginx -> storefront:8000 | backend:9000 | cms:1337
                         \---- private/VPN ----> Infrastructure VPS
```

Use provider private networking first, then WireGuard. The deployer blocks if PostgreSQL (`5432`) or MinIO (`9000`) cannot be reached through the configured Infrastructure private address; it never falls back to a public Infrastructure endpoint. Do not place private IPs in images, source, or committed Compose files.

The Application VPS must never provision or retain PostgreSQL, Redis, or MinIO **server** containers, volumes, networks, or listeners. Its preflight fails before deployment if any local PostgreSQL (`5432`), Redis (`6379`), MinIO API (`9000`), or MinIO Console (`9001`) state is detected. `minio/mc` is an allowed short-lived client, not a server. All Medusa/Strapi database, Redis, and S3 configuration resolves to the Infrastructure VPS private address (`10.0.0.215` in the current proven deployment).

## Reusable deployment

`scripts/deploy/application.sh` is the dependency-light canonical entry point; `pnpm deploy:application` is its convenience alias. It checks immutable local inputs, PEM/known-host trust, private connectivity, Docker/Compose, UFW read-only state, and safe checkout state before deployment. A new checkout uses the secret-bearing Git URL only for bootstrap clone/fetch, then persists a credential-free origin. An already-present valid checkout is treated as operator-managed: its remote is preserved, one authenticated fetch/update is used, and local changes block rather than being reset. The deployer uses one strict SSH ControlMaster TCP connection, three sequential bounded admission attempts, `COMPOSE_PARALLEL_LIMIT=1`, and controlled service startup. It builds deterministic commit-tagged local images, validates service/public routes, and checks that only Nginx owns public bindings.

The remote deployer takes an exclusive deployment lock. It must run one major build, migration, bootstrap, seed, or MinIO preflight at a time; slow BuildKit work needs process/CPU/I/O/log evidence before it is called stalled. The preflight checks private TCP reachability to PostgreSQL, Redis, and MinIO, then uses one deterministically named `minio/mc` container with a 30-second timeout and bounded exact-container cleanup to authenticate both fixed buckets and prove cross-bucket denial.

The deployer maps Infrastructure-scoped `MINIO_MEDUSA_*` and `MINIO_STRAPI_*` credentials to the application names, derives the private MinIO endpoint from the Infrastructure private IP, and derives public URLs/CORS/media URLs from the verified panel and CMS domains. It never copies root MinIO credentials, SSH settings, or Git deployment credentials into `.env.runtime`.

`MAIN_DOMAIN`, `MEDUSA_PANEL_DOMAIN`, and `STRAPI_PANEL_DOMAIN` are the only authoritative operator domain inputs. The deployer derives `www.$MAIN_DOMAIN`, internal compatibility host variables, CORS origins, public URLs, media URLs, and ACME names from them; supplemental handoff domains are fallback-only and never override these inputs.

On a first deployment it starts HTTP-bootstrap Nginx, verifies all four public DNS records against the configured Application public IP, and then obtains a certificate through the ACME webroot. Existing certificates are reused. A DNS/certificate blocker leaves the applications staged behind HTTP bootstrap; certificate paths are never required as local inputs.

Redis is Infrastructure-only. The Application Compose file contains no Redis service, volume, or image. The protected runtime derives one `REDIS_URL` for Medusa from the Infrastructure private IP and operator-owned `REDIS_PASSWORD`; it never receives the raw password. Medusa uses the supported Redis Event and Workflow Engine modules plus Redis-backed sessions, with PostgreSQL advisory locking and no optional Redis Caching Module. The deployer validates an authenticated private Redis connection before Medusa migration and blocks incomplete production Redis/Event/Workflow/Locking configuration. UFW is externally managed and the deployer never changes it.

`full` and `backend` deployments run the supported Medusa migration, then the narrow API-key/sales-channel bootstrap. It requires exactly one existing Store with an enabled default Sales Channel, creates/reuses one `pet-shop-storefront` publishable key, links it idempotently, and keeps the key only in protected runtime configuration. A `storefront` deployment preserves that protected key and blocks if it is absent; it does not invoke Medusa migration/bootstrap. It never runs the sample/initial-data seed. Strapi's storefront reads are published Article/Category requests, so its server-only API token is optional and omitted by default.

For fresh Medusa data only, the order is private connectivity, `backend-migration`, Medusa migrations, minimal commerce bootstrap, canonical `categories`, canonical `locations`, backend rollout, and health verification. The image family `pet-shop-backend-migration:source-*` belongs here as an Application utility and must not be confused with database infrastructure. Retention is one current successful coherent release plus one immediately previous coherent successful release across all four application image families; delete older migration versions only when their release is not retained and exact container/deployment provenance proves them unused. Registered production seeds use `scripts/deploy/run-backend-seed.sh`; do not run sample, demo, full-data, or unrelated initial seeds.

Normal deployment never resets Infrastructure data, rotates Infrastructure credentials, creates/recreates Admins, or resets Admin passwords. Fresh provisioning or an explicit operator reset may initialize state and create `admin@pawsland.ir` for Medusa and Strapi (Strapi name `Pawsland Admin`), but must verify real logins at the panel and CMS URLs. Strapi schema initialization and the project Article/Category public-permission bootstrap remain normal CMS behavior; demo content is forbidden.

See [production environment inventory](environment-inventory.md) for the protected-file split, runtime validation, and public/private variable boundary.

## Operation

Run `./scripts/deploy/application.sh`; it does not require a globally installed `pnpm`. A full deployment uses the low-resource sequence: Medusa migration/bootstrap, backend build/start, CMS build/migration/start, Storefront build/start, then Nginx and TLS. Targeted updates reuse the same checkout, protected runtime file, lock, private-dependency checks, bounded MinIO preflight, and sequential execution: `backend` includes Medusa migration/bootstrap; `cms` runs only its CMS migration/initialization; `storefront` builds/reconciles only Storefront and never mutates Medusa state. Nginx is reconciled only by the full path or when its configuration is explicitly in scope. Do not create a local production environment file.

After a successful full deployment, the deployer records the current and previous coherent release tags in the protected Application runtime directory, after all final topology validation passes. It records the deployment's prior runtime tag when bootstrapping the record. `docker/scripts/clean.sh --image-retention` requires that record to match current runtime; `--apply` is required before exact image-ID removal. It preserves the current release and exactly one previous rollback release across backend, backend-migration, CMS, and Storefront—never every historical commit tag. If it cannot prove the predecessor, it stops without deleting images. Restore a database only through the Infrastructure recovery process. Renew certificates through the same ACME webroot, reload Nginx, and verify `https://<domain>/healthz`.
