# Application VPS

Run `pnpm deploy:application` from the repository root with immutable local deployment inputs. It uses strict SSH and creates `/opt/pet-shop-application/.env.runtime` remotely with only application runtime values; it never copies `DEPLOYMENT_GIT_REPOSITORY` there. Only Nginx publishes `80` and `443`; storefront (`8000`), Medusa (`9000`), and Strapi (`1337`) use `expose` on `pet-shop-app-network`.

## Topology

```txt
Internet -> Nginx -> storefront:8000 | backend:9000 | cms:1337
                         \---- private/VPN ----> Infrastructure VPS
```

Use provider private networking first, then WireGuard. The deployer blocks if PostgreSQL (`5432`) or MinIO (`9000`) cannot be reached through the configured Infrastructure private address; it never falls back to a public Infrastructure endpoint. Do not place private IPs in images, source, or committed Compose files.

## Reusable deployment

`scripts/deploy/application.sh` is the dependency-light canonical entry point; `pnpm deploy:application` is its convenience alias. It checks immutable local inputs, PEM/known-host trust, private connectivity, Docker/Compose, UFW read-only state, and safe checkout state before deployment. It uses the secret-bearing Git URL only for clone/fetch, immediately changes `origin` to the credential-free URL, and verifies no configured remote contains credentials. Existing managed checkouts with uncommitted tracked changes block rather than being reset. It builds the checked-out source using deterministic commit-tagged local images, runs non-destructive Medusa and Strapi migrations, validates service and public routes, and checks that only Nginx owns public bindings.

The deployer maps Infrastructure-scoped `MINIO_MEDUSA_*` and `MINIO_STRAPI_*` credentials to the application names, derives the private MinIO endpoint from the Infrastructure private IP, and derives public URLs/CORS/media URLs from the verified panel and CMS domains. It never copies root MinIO credentials, SSH settings, or Git deployment credentials into `.env.runtime`.

`MAIN_DOMAIN`, `MEDUSA_PANEL_DOMAIN`, and `STRAPI_PANEL_DOMAIN` are the only authoritative operator domain inputs. The deployer derives `www.$MAIN_DOMAIN`, internal compatibility host variables, CORS origins, public URLs, media URLs, and ACME names from them; supplemental handoff domains are fallback-only and never override these inputs.

On a first deployment it starts HTTP-bootstrap Nginx, verifies all four public DNS records against the configured Application public IP, and then obtains a certificate through the ACME webroot. Existing certificates are reused. A DNS/certificate blocker leaves the applications staged behind HTTP bootstrap; certificate paths are never required as local inputs.

Redis is intentionally absent. The Application Compose file contains no Redis service, volume, dependency, or required runtime variable. UFW is externally managed and the deployer never changes it.

After Medusa migration, deployment runs the supported API-key/sales-channel workflows through a narrow bootstrap script. It requires exactly one existing Store with an enabled default Sales Channel, creates/reuses one `pet-shop-storefront` publishable key, links it idempotently, and keeps the key only in protected runtime configuration. It never runs the sample/initial-data seed. Strapi's storefront reads are published Article/Category requests, so its server-only API token is optional and omitted by default.

See [production environment inventory](environment-inventory.md) for the protected-file split, runtime validation, and public/private variable boundary.

## Operation

Run `./scripts/deploy/application.sh`; it does not require a globally installed `pnpm`. The remote deployer builds the checked-out source before migrations/startup. For an approved service-only recovery, use the existing `docker/deployment/rebuild-*.sh` wrappers with the protected remote runtime file; do not create a local production environment file.

Preserve previous commit-tagged images for rollback; restore a database only through the Infrastructure recovery process. Renew certificates through the same ACME webroot, reload Nginx, and verify `https://<domain>/healthz`.
