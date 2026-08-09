---
title: 'Docker two-VPS production deployment'
type: 'feature'
created: '2026-07-29'
status: 'done'
review_loop_iteration: 0
baseline_commit: '9c080e33cf62e1013e3e6c9a1378bb71a62ae1b8'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/_bmad-output/project-context.md'
  - '{project-root}/_bmad-output/implementation-artifacts/spec-unified-same-origin-api-routing.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The three production applications have no container or two-VPS deployment definition, despite depending on remote PostgreSQL and MinIO and fixed same-origin browser routes.

**Approach:** Add independently buildable production images, an application-VPS-only Compose stack, a templated Nginx edge, operational scripts, and compact deployment guidance. PostgreSQL and MinIO remain remote infrastructure services.

## Boundaries & Constraints

**Always:** Node 22 and pnpm 10.11.1; root Docker build context; non-root runtime where supported; secrets only in ignored environment files; Compose exposes only Nginx; storefront remains port 8000; browser routing remains `/api/commerce/store/*`, allowlisted `/api/content/{articles,categories}/*`, `/api/app/*`, `/media/commerce/*`, and `/media/content/*`; application server calls use Docker service names; remote storage/database hosts come only from environment configuration.

**Ask First:** Any production database creation/deletion, data migration, seed execution, firewall/policy mutation, certificate issuance, callback/webhook registration, Redis introduction, or change to application business/API behavior.

**Never:** Put or provision PostgreSQL, MinIO, or Redis (including containers, volumes, networks, or listeners) on the Application VPS; hardcode VPS IPs; publish application ports; proxy Strapi/MinIO Admin; expose arbitrary buckets, credentials, signed-object rewrites, or secrets; run migrations/seeds during image build/start; use development servers. Application deployment must stop when any local data service exists or when a database/Redis/S3 endpoint does not use the Infrastructure private address.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Remote preflight | Valid remote URL/config | Database TCP, S3 endpoint, two buckets, and optional disabled Redis checks succeed | Fails before Compose starts; hides credentials |
| Nginx routing | Public fixed namespace | Prefix translates exactly once; query, auth/cookies, `Set-Cookie`, range/validators survive | Unknown content/bucket/admin paths are not proxied |
| Explicit migration | Operator invokes migration script | One-shot production image command exits with result | No long-running server; non-zero failure stops deploy |
| Independent service | Operator starts a named service | It can join `app-network`; runtime dependencies remain documented | Health/deep checks report unavailable upstreams |

</frozen-after-approval>

## Current Proven Deployment Baseline

- Infrastructure owns only private PostgreSQL 18, authenticated persistent Redis, and MinIO at `10.0.0.215`; Application owns the four runtime services plus `backend-migration` and permitted `minio/mc` client utilities.
- The Application preflight rejects PostgreSQL/Redis/MinIO server containers, volumes, networks, and listeners, while allowing the short-lived MinIO client. Runtime database, Redis, and MinIO hosts must be the private Infrastructure address.
- `pet-shop-backend` and `pet-shop-strapi` are separate non-superuser LOGIN database owners. Scoped MinIO identities may access only their fixed bucket and must fail cross-bucket access.
- Deployment is serialized with `COMPOSE_PARALLEL_LIMIT=1`, a single deploy lock, bounded named MinIO preflight/cleanup, and provenance-only Docker cleanup. Normal deployment reuses credentials/state/Admins; explicit fresh provisioning alone may initialize them.
- Canonical Medusa fresh-data sequence includes the minimal commerce bootstrap and registered `categories`/`locations` seeds only. The current retained evidence image is `pet-shop-backend-migration:source-6d07ce7bd8e9`; future source tags remain dynamic.

## Active Implementation Constraints

- Affected applications: storefront runtime/config, Medusa runtime/config, and CMS runtime/config; no business logic or API contract changes.
- Instructions reviewed: root and all three application `AGENTS.md`; deployment is operational but must preserve storage, routing, seed, and documentation contracts.
- Documentation reviewed: repository architecture/testing, same-origin routing/environment, backend architecture/migration rules, CMS operations/media/database rules.
- Pattern evidence: `medusa-config.ts`, CMS database/plugins/server config, storefront `routing-config.js` and server URL resolvers; `spec-unified-same-origin-api-routing.md` is the edge contract.
- Validation: independent Docker builds, Compose/Nginx config checks, safe remote preflight when credentials/network are supplied, application builds, and `git diff --check`.

## Code Map

- `apps/{backend,storefront,cms}/package.json` -- real production build/start/migrate/seed commands.
- `apps/backend/medusa-config.ts`, `apps/cms/config/{database,plugins,server}.ts` -- remote service and port contracts.
- `apps/storefront/next.config.js`, `routing-config.js` -- standalone output and same-origin edge contract.
- `compose.production.yml`, `docker/nginx/**`, `docker/scripts/**` -- new application-VPS deployment surface.
- `docs/deployment/**` and application operational docs -- canonical operator guidance.

## Tasks & Acceptance

**Execution:**
- [x] Add root-context multi-stage Dockerfiles and `.dockerignore` files; use standalone Next output and keep runtime assets/config correct.
- [x] Add application-only Compose, environment template, internal network, health/dependency behavior, log rotation, and no database/object-storage services.
- [x] Add an Nginx template/start entrypoint for TLS, health, exact namespace translation, and fixed remote media buckets.
- [x] Add executable lifecycle, build, migration, seed, deploy, cleanup, health, and remote-preflight scripts that resolve the repository root safely.
- [x] Add compact architecture, VPS, Nginx, operations, recovery, and troubleshooting documentation; update existing routing/operations references.
- [x] Validate images/configs locally and record unavailable remote/TLS/live-flow checks without claiming success.

**Acceptance Criteria:**
- Given each root-context Docker build, when run independently, then backend, storefront, and CMS images build without secrets or migrations/seeds.
- Given production Compose configuration, when rendered with an operator `.env.production`, then only Nginx publishes `80/443` and no `postgres` or `minio` service exists.
- Given a public request, when it targets one of the fixed routes, then Nginx selects the intended upstream and never exposes administration or arbitrary MinIO paths.
- Given unavailable remote infrastructure, when `up.sh` or `deploy.sh` runs, then it fails before app startup with a clear, redacted diagnostic.
- Given a normal deployment, when migration/seed behavior is considered, then migration is opt-in and the idempotent backend seed requires an additional explicit confirmation.

## Spec Change Log

- 2026-07-29: Review found deploy-mode incompatibility, callback/payment namespace omissions, unsafe edge forwarding/media methods, and incomplete preflight/operations. Switched pnpm deploy to `--legacy`, exposed only fixed payment callbacks, replaced client-controlled XFF, restricted media methods, added Redis protocol checks/timeouts/TLS choice, registry image variables, certificate reload guidance, and public build argument handling. Avoids unshippable images, broken payment completion, OTP-rate-limit spoofing, and unsafe media proxying. Keep the two-VPS boundary, fixed service namespaces, runtime-only secrets, explicit migrations, and no application Redis container.

## Design Notes

Nginx must render the infrastructure hostname from a container environment template at startup because stock configuration parsing does not safely interpolate arbitrary runtime variables. `/media/commerce/` and `/media/content/` each proxy only their configured fixed bucket. A backend build showed Medusa's fake Redis fallback when `redisUrl` is absent, so remote Infrastructure-VPS Redis is required for Medusa session storage and remains outside application Compose.

## Verification

**Commands:**
- `docker build -f apps/backend/Dockerfile -t pet-shop-backend:test .` -- image builds.
- `docker build -f apps/storefront/Dockerfile -t pet-shop-storefront:test .` -- standalone image builds.
- `docker build -f apps/cms/Dockerfile -t pet-shop-cms:test .` -- image builds.
- `docker compose --env-file .env.production -f compose.production.yml config` -- rendered schema is valid.
- `docker compose --env-file .env.production -f compose.production.yml run --rm nginx nginx -t` -- rendered Nginx syntax is valid.
- `pnpm --filter @petshop/backend build`, `pnpm --filter @petshop/storefront build`, `pnpm --filter cms build` -- source builds remain valid.
- `git diff --check` -- no whitespace errors.

**Manual checks (if no environment):**
- From an application container, verify PostgreSQL and S3 connectivity/buckets without logging credentials; deploy with real certificates; probe all fixed routes plus auth/cart/checkout/payment/wallet/blog/uploads and range media.

**Results (2026-07-29):**
- Backend and CMS source builds passed. The standalone storefront build passed inside Docker without backend/CMS DNS; dynamic homepage rendering plus safe static-path/sitemap fallbacks keep service outages from blocking image builds. Storefront lint remains blocked by the pre-existing `eslint-config-next/core-web-vitals` ESM-resolution failure.
- All independent Docker images passed: `pet-shop-backend:test`, `pet-shop-storefront:test-bare`, and `pet-shop-cms:test`; runtime artifact checks also passed. Backend build's Redis fallback warning occurs only because production runtime variables are intentionally absent during image build.
- Compose rendering, shell syntax, template substitution, `git diff --check`, and image runtime-layout checks passed. Nginx container syntax with real certificates, remote dependency preflight, TLS, and live-flow probes require actual infrastructure/certificates and are unverified.

## Suggested Review Order

**Two-VPS runtime boundary**

- Compose keeps databases, object storage, and Redis remote while exposing only Nginx.
  [`compose.production.yml:10`](../../compose.production.yml#L10)

- Medusa uses remote Redis rather than its in-memory production fallback.
  [`medusa-config.ts:70`](../../apps/backend/medusa-config.ts#L70)

**Public edge and routing**

- Fixed namespace translation preserves same-origin routing without exposing admin surfaces.
  [`app.conf.template:28`](../../docker/nginx/templates/app.conf.template#L28)

- Media is fixed-bucket, HTTPS-capable, and read-only at the edge.
  [`app.conf.template:39`](../../docker/nginx/templates/app.conf.template#L39)

**Images and build isolation**

- Storefront standalone image keeps build-time public inputs separate from runtime service origins.
  [`Dockerfile:15`](../../apps/storefront/Dockerfile#L15)

- Dynamic homepage and safe static-path fallbacks permit independent image builds.
  [`page.tsx:13`](<../../apps/storefront/src/app/(main)/page.tsx#L13>)

**Operations and validation**

- Remote preflight authenticates database, Redis, and bucket access without logging secrets.
  [`verify-remote-services.sh:5`](../../docker/scripts/verify-remote-services.sh#L5)

- Compact deployment docs define VPS, registry, TLS, migration, backup, and rollback operations.
  [`docker.md:3`](../../docs/deployment/docker.md#L3)
