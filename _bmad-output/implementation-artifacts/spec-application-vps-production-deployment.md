---
title: 'Application VPS production deployment'
type: 'feature'
created: '2026-08-02'
status: 'in-progress'
review_loop_iteration: 0
baseline_commit: '9fa18e0473dac28c64c28437b4b927d19b387c18'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/_bmad-output/project-context.md'
  - '{project-root}/_bmad-output/implementation-artifacts/spec-docker-two-vps-production-deployment.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-pet-shop-2026-07-28/ARCHITECTURE-SPINE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The application VPS has DNS and private infrastructure connectivity but no Docker/Nginx application deployment, HTTPS edge, or operational release process.

**Approach:** Deploy the existing production application Compose stack on the application VPS using protected, separate runtime and infrastructure environment files; add canonical domain routing with fixed private-MinIO media paths and compatibility aliases; issue TLS only after DNS validation; and document safe deployment, backup, health, and rollback operations.

## Boundaries & Constraints

**Always:** Use strict dedicated SSH trust; only Nginx publishes 80/443; PostgreSQL, MinIO, and Redis remain private at `10.0.0.107`; load generated application credentials only from protected files; preserve Medusa workflows, callback routes, same-origin API ownership, legacy media aliases, and existing database/MinIO data; use immutable image references; validate migrations/backups before release; keep browser URLs free of private hosts and secrets.

**Ask First:** Initial data seeds, creation of Medusa/Strapi administrators, destructive database operations, payment/webhook provider changes, DNS changes, or certificate issuance before verified DNS.

**Never:** Publish application container ports, use development servers/in-memory Redis, expose arbitrary MinIO buckets/admin surfaces, use public infrastructure endpoints, add MinIO/PostgreSQL/Redis to application Compose, print/commit secrets, or remove legacy media paths.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Release preflight | Protected env files and private services available | Authenticated database/MinIO/Redis checks pass before app startup | Abort with redacted diagnostics |
| Canonical/legacy media | Fixed Medusa or Strapi object path | `/media/medusa` + `/media/commerce`, or `/media/strapi` + `/media/content`, serve the same fixed-bucket object | Reject methods, traversal, arbitrary buckets, and unknown media prefixes |
| TLS issuance | Four A records resolve to application public IP | HTTP ACME challenge succeeds, then HTTPS virtual hosts activate | Abort without certificate request when DNS or HTTP validation fails |
| Migration | Backup exists and one-off migration succeeds | Backend migration completes before backend rollout | Do not start release on failure; never auto-rollback schema |

</frozen-after-approval>

## Active Implementation Constraints

- Affected applications: backend runtime/admin and Redis contract; storefront runtime/public same-origin routes; CMS production server/proxy/media runtime; no business/API contract changes.
- Instructions reviewed: root plus backend, storefront, CMS `AGENTS.md`; deployment must retain generated OpenAPI, CORS, RTL, blog, MinIO, workflow, and data-safety contracts.
- Architecture evidence: `compose.production.yml`, `docker/nginx/templates/app.conf.template`, `docker/scripts/*`, backend `medusa-config.ts`, CMS config, storefront routing contract, and the completed two-VPS deployment spec.
- Deployment constraints: Compose is application-only; current Nginx route set must gain distinct `www`, panel, CMS, ACME, canonical/alias media vhosts without generic storage routing; Redis is Infrastructure-only and private-only, with no Application VPS Redis service.

## Code Map

- `compose.production.yml` -- application services, per-service environment wiring, immutable images, internal ports, health/dependency behavior.
- `docker/nginx/{templates,proxy_params}` -- HTTP ACME, HTTPS virtual hosts, exact route transforms, headers, fixed media aliases.
- `docker/scripts/*`, `scripts/production/*` -- redacted preflight, backup, migration, release, health, renewal, and rollback commands.
- `apps/backend/medusa-config.ts`, `apps/cms/config/server.ts`, `apps/cms/config/plugins.ts`, storefront runtime config -- verified public URLs, proxy awareness, private storage/database use.
- `docs/deployment/*` -- canonical operations and recovery documentation.

## Tasks & Acceptance

**Execution:**
- [ ] Inspect application/runtime configs and Dockerfiles; prepare secret-free examples plus protected application `.env.production`, preserve `.env.infrastructure`, and safely merge Compose interpolation.
- [ ] Add explicit protected-file validation, private dependency preflight, timestamped PostgreSQL backups, one-off Medusa migration, supported Strapi preparation, immutable-image build/tag recording, and non-destructive rollback scripts.
- [ ] Extend Nginx with temporary ACME HTTP hosts, canonical HTTPS hosts, `www` redirect, panel/CMS reverse proxies determined from live build behavior, required forwarding headers, and fixed canonical/compatibility media mappings.
- [ ] Configure production CORS/public URLs/callback origins only through verified environment/configuration, start services in dependency order, and validate internal health before edge startup.
- [ ] Verify DNS from application VPS, issue/renew Let’s Encrypt certificates, enable HTTPS, and run safe route, auth, media, header, private-IP-leak, and container-port probes.
- [ ] Update canonical deployment documentation with topology, domains, protected files, Redis, migration/backup, TLS renewal, monitoring, console tunnel, and rollback steps.

**Acceptance Criteria:**
- Given a release, when protected preflight runs, then the backend alone receives the Redis URL and all private dependencies authenticate without public endpoints.
- Given HTTP(S) traffic, when it reaches each public domain/path, then only the intended internal service/fixed bucket is selected and no container or infrastructure port is public.
- Given legacy media URLs, when they request an object, then they proxy internally to the same fixed bucket without redirects or private endpoint leakage.
- Given DNS/certificates, when all four A records are verified, then ACME issuance, HTTPS redirects, certificate dry-run renewal, and public health probes pass.
- Given a failed migration or unhealthy service, when deployment runs, then it stops before edge promotion and preserves images, volumes, backups, and rollback evidence.

## Design Notes

The existing public media namespaces (`commerce`/`content`) remain permanent internal-proxy aliases for the new canonical (`medusa`/`strapi`) namespaces. This avoids rewriting stored object URLs or invalidating range/image optimization behavior. Private MinIO remains HTTP only on the provider network; public TLS terminates solely at application Nginx.

Current operator direction supersedes the earlier Redis premise: Medusa uses one authenticated, persistent, private Infrastructure Redis instance for server/session, Event, and Workflow responsibilities. The Application deployer derives a protected `REDIS_URL`, validates it sequentially, uses PostgreSQL locking, and blocks fake/in-memory Redis fallback. Application Compose never starts Redis.

## Verification

**Commands:**
- `scripts/deploy/application.sh` -- validates immutable inputs without creating local runtime env files.
- application-VPS private TCP/authenticated preflight to PostgreSQL and MinIO -- all pass from the configured private IP.
- backend migration, CMS supported startup, service health checks, `nginx -t`, certificate renewal dry-run, and public route/media probes -- all pass before completion.
- `git diff --check` and applicable backend/storefront/CMS builds -- clean output or documented pre-existing blockers.
