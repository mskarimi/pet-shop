---
title: 'Production Nginx routing ownership'
type: 'refactor'
created: '2026-08-09'
status: 'done'
review_loop_iteration: 0
baseline_commit: '4867ff965dc1ac9a66d9c5b81d8c756c9ee4cd99'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/docs/deployment/policy.md'
  - '{project-root}/docs/deployment/nginx.md'
  - '{project-root}/apps/storefront/docs/platform/service-routing.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The production edge must be demonstrably authoritative for the Storefront's established same-origin Medusa, published Strapi, and fixed-bucket media paths, while the existing Next.js rewrite contract stays read-only and continues to support normal local development.

**Approach:** Derive a routing matrix from the current rewrite definitions, reconcile only the reusable Nginx/deployment documentation or configuration gap that remains, and validate that production path precedence sends external service traffic to its intended upstream before the Storefront fallback.

## Boundaries & Constraints

**Always:** Leave `apps/storefront/next.config.js` and its rewrite sources/destinations untouched. Preserve the Storefront URL contract, direct Medusa and Strapi domains, public read-only Article/Category permissions, private MinIO access, TLS/ACME flow, proxy headers, methods/bodies/queries, and only-Nginx public bindings. Keep development dependent solely on Next rewrites; use the existing Application deployer with its sequential resource limits and read-only UFW handling.

**Ask First:** Any change to a bucket policy, storage credentials, service domain/CORS/callback, public exposure, environment input, Infrastructure resource, or a route outside the derived external rewrite inventory.

**Never:** Modify Next configuration; expose MinIO, credentials, private addresses, Strapi Admin, MinIO Console, or an arbitrary `/api/` proxy; change Strapi permissions; deploy Infrastructure; mutate UFW; create a manual production path; print protected runtime values.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Medusa Store | `/api/commerce/store/<nested>?q=1` | Nginx maps to backend `/store/<nested>?q=1`, retaining request method, body, and headers | Other commerce paths remain 404 or their existing explicit callback route |
| Strapi allowlist | `/api/content/articles/<nested>?q=1` or categories equivalent | Nginx maps to CMS `/api/articles|categories/<nested>?q=1` | Other content paths remain 404 |
| Media | `/media/commerce|content/<key>?v=1` | Nginx maps to that fixed bucket/key with GET/HEAD and range support | Other media paths remain 404; write methods denied |
| Storefront/static | `/_next/*`, `/api/app/*`, page route, ACME challenge | Existing specific handling or final Storefront fallback remains intact | No service location captures it |

</frozen-after-approval>

## Code Map

- `apps/storefront/next.config.js`, `apps/storefront/routing-config.js` -- read-only source of the development external rewrite contract.
- `docker/nginx/templates/app.conf.template` -- production-like single-domain Nginx route implementation.
- `docker/nginx/templates/production.conf.template` -- TLS production server and direct panel/CMS domain routing.
- `docker/nginx/proxy_params`, `compose.production.yml` -- shared headers and canonical upstream/runtime names.
- `scripts/deploy/application.sh`, `scripts/deploy/application/remote-deploy.sh`, `scripts/production/validate-nginx.sh` -- canonical safe delivery and rendered syntax validation path.
- `docs/deployment/nginx.md`, `apps/storefront/docs/platform/service-routing.md` -- canonical operational and Storefront routing contracts.

## Tasks & Acceptance

**Execution:**
- [x] Read-only inventory the five external development rewrites and record each exact source-to-upstream transformation, including the no-segment form and query preservation.
- [x] Reconcile the Nginx production template only if the inventory exposes a missing or semantically different external route; retain established non-rewrite callback/legacy routes.
- [x] Update the two canonical routing guides to state development Next ownership, production Nginx precedence over the Storefront catch-all, exact allowlists, media privacy, and that retained Next configuration is intentional.
- [x] Render/bootstrap-test and production-test Nginx, inspect the generated route order, run focused rewrite tests and applicable Storefront validation, then run `git diff --check`.
- [x] Commit, push `main`, and run the existing full Application reconciliation twice only after local verification; collect safe functional, TLS, exposure, and direct-domain evidence without logging protected values.

**Acceptance Criteria:**
- Given every external rewrite, when its same public path is requested in development, then Next retains the existing destination transformation and local Nginx is unnecessary.
- Given the same paths in production, when Nginx evaluates them, then its specific location reaches backend, CMS, or the fixed media bucket before `location /` can reach Storefront.
- Given normal Storefront, Next static/image, direct Medusa/CMS, HTTPS/redirect, and media requests, when validation runs, then they retain their established behavior without exposing Infrastructure or public application container ports.
- Given two Application reconciliations, when the second completes, then configuration is reused without duplicate locations, certificate issuance, Infrastructure deployment, UFW change, or Next configuration change.

## Design Notes

The current source already contains the exact five external development routes and equivalent Nginx locations. The likely minimal code change is documentation clarity rather than a second proxy mechanism: production templates use `^~` service locations and trailing-slash `proxy_pass` values to replace responsibility prefixes while preserving wildcard suffixes and queries. Existing `/api/commerce/payment/` and legacy media aliases are outside the rewrite inventory and remain unless separately changed.

## Verification

**Commands:**
- `node --experimental-strip-types --test apps/storefront/scripts/test-same-origin-routing.mjs` -- existing rewrite/media contract passes.
- `scripts/production/validate-nginx.sh bootstrap` and `scripts/production/validate-nginx.sh production` -- rendered Nginx syntax passes with protected runtime data held locally/remotely only.
- `pnpm --filter @petshop/storefront lint` and `pnpm --filter @petshop/storefront build` -- report result or verified environmental blocker.
- `git diff --check` -- no whitespace errors; `git diff -- apps/storefront/next.config.js` remains empty.

**Manual checks (if no CLI):**
- Inspect rendered locations and proxy-pass URI replacement against the matrix; after deployment use redacted functional requests plus Docker/`ss`/inspect output to confirm routing, direct domains, TLS, and only Nginx public exposure.

## Suggested Review Order

**Production ownership**

- Exact media locations close the zero-segment wildcard gap before Storefront fallback.
  [`production.conf.template:26`](../../docker/nginx/templates/production.conf.template#L26)

- The reference template preserves the same narrowed service boundary.
  [`app.conf.template:28`](../../docker/nginx/templates/app.conf.template#L28)

- Shared forwarding headers discard untrusted client forwarding chains.
  [`proxy_params:1`](../../docker/nginx/proxy_params#L1)

**Regression protection and documentation**

- Static assertions lock routing transformation, order, and media restrictions.
  [`test-nginx-routing-contract.mjs:8`](../../scripts/production/tests/test-nginx-routing-contract.mjs#L8)

- The operational contract distinguishes development rewrites from production edge ownership.
  [`nginx.md:18`](../../docs/deployment/nginx.md#L18)
