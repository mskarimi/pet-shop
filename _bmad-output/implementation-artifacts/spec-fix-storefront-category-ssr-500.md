---
title: 'Fix production category SSR 500'
type: 'bugfix'
created: '2026-08-09'
status: 'in-review'
review_loop_iteration: 0
baseline_commit: 'df0e1a85dc14b66189af086fa49af6f051ff0791'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/docs/deployment/policy.md'
  - '{project-root}/apps/storefront/docs/platform/server-client-boundaries.md'
  - '{project-root}/apps/storefront/docs/platform/service-routing.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Valid production category pages such as `/categories/dog` return HTTP 500, while the home page returns 200. The Storefront error is a Next.js `DYNAMIC_SERVER_USAGE` server-rendering failure, not a failed Medusa request: the category route combines request-header inspection with a static/ISR route declaration. The canonical `storefront` deployment path also incorrectly runs Medusa migration/bootstrap.

**Approach:** Make the affected category route explicitly request-rendered so its crawler header detection and current React Query server prefetch continue to run on the Next.js server. Amend the existing canonical deployer so only `full` and `backend` run Medusa migration/bootstrap; retain scoped-target safety preflights and preserve the protected publishable key for a Storefront-only build.

## Boundaries & Constraints

**Always:** Keep category SSR and React Query hydration; retain Axios and the shared API resolver; server Medusa calls must use `MEDUSA_INTERNAL_URL`, while browser requests remain `/api/commerce`; preserve `generateMetadata`, `notFound`, translation/RTL behavior, and existing category paths/query keys. Keep the existing canonical deployer, lock, private-topology/runtime/resource checks, and sequential build policy. A Storefront target must not migrate/bootstrap Medusa or rebuild/restart backend, CMS, or Nginx.

**Ask First:** Any change to Nginx, backend/API contract, category data/seeds, public routes, credentials, Infrastructure services, or an expansion beyond the existing canonical Application deployer.

**Never:** Hide errors with fallback data, remove SSR/prefetch, turn the route client-only, hardcode categories/IPs, weaken service boundaries, restart services during diagnosis, modify PostgreSQL/Redis/MinIO, run migrations/seeds, rotate credentials, or change valid missing-category 404 behavior.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Valid top-level category | `/categories/dog` with a healthy Medusa category endpoint | Request-rendered page returns 200 with category content; SSR fetches use internal Medusa origin. | Propagate real transport/backend failures; do not fabricate data. |
| Valid nested selection | `/categories/dog?category=dog-food` | Returns 200 and renders the selected nested category. | Retain existing selection behavior. |
| Missing category | Unknown category handle | Existing `generateMetadata`/page behavior returns an appropriate 404. | Do not convert it into 200 or a broad 500 fallback. |
| Crawler request | Valid category with crawler User-Agent | Server can inspect request headers without static-generation failure. | Preserve crawler-specific product rendering behavior. |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/app/(main)/categories/[category]/page.tsx` -- failing route: `revalidate = 3600` and `headers()` occur in the same rendering path; owns metadata, category prefetch, and crawler flag.
- `apps/storefront/src/queries/categories.ts` -- server/client query options for the two category API calls; must remain unchanged unless evidence requires otherwise.
- `apps/storefront/src/lib/api/{config,client}.ts` and `src/lib/routing/urls.ts` -- central Axios base selection: server resolves `MEDUSA_INTERNAL_URL`, browser resolves `/api/commerce`.
- `compose.production.yml` and `docker/nginx/templates/production.conf.template` -- production contract supplies `http://backend:9000` to Storefront and maps public commerce traffic to Medusa; live diagnostics confirmed these are healthy.
- `scripts/deploy/application/{application,remote-deploy}.sh` -- canonical strict-SSH and target-controlled Application rollout; scoped Storefront target must retain preflights without Medusa mutation.
- `docs/deployment/{policy,application-vps,docker}.md` -- canonical target ownership and deployment-operation rules.

## Active Implementation Constraints

- Affected application: `apps/storefront`; deployment scope is Application VPS Storefront only.
- Use the existing route, shared Axios/service, React Query options/keys, and server-first boundary; no direct URL construction or new client abstraction.
- `GET /store/product-categories` remains the verified Store API contract with the existing publishable-key interceptor; no OpenAPI/backend change is in scope.
- Run `pnpm --filter @petshop/storefront lint`, `pnpm --filter @petshop/storefront build`, and `git diff --check`; then verify live public category paths and Storefront logs.

## Tasks & Acceptance

**Execution:**
- [x] `apps/storefront/src/app/(main)/categories/[category]/page.tsx` -- reconcile the route's static/ISR declaration with its intentional `headers()` request dependency; remove obsolete static generation while preserving SSR and crawler detection.
- [x] `scripts/deploy/application/remote-deploy.sh` -- scope Medusa migration/bootstrap to `full`/`backend`, preserve/validate the protected publishable key for scoped Storefront builds, and retain target health validation without backend/CMS/Nginx rollout.
- [x] `docs/deployment/{policy,application-vps,docker}.md` and Storefront server-boundary guidance -- record the scoped-deployment and request-rendering invariants in their existing canonical locations.
- [ ] Application VPS Storefront rollout -- after static checks pass, deploy only through `./scripts/deploy/application.sh storefront`; do not run Medusa migration/bootstrap, backend/CMS/Nginx rollout, seeds, or Infrastructure operations.

**Acceptance Criteria:**
- Given valid production category data, when `/categories/dog` is requested, then it returns HTTP 200 without `DYNAMIC_SERVER_USAGE`, Axios/fetch, URL, or connection errors.
- Given a crawler request to the same route, when its headers are inspected, then SSR succeeds and the crawler flag remains available to the category grid.
- Given `MEDUSA_INTERNAL_URL=http://backend:9000`, when category SSR prefetch runs, then `GET /store/product-categories` succeeds with its current publishable-key behavior.
- Given an unknown category, when it is requested, then it remains a valid 404 rather than a fabricated success.

## Spec Change Log

## Design Notes

The live Storefront container is healthy and has the correct runtime internal origins, the `backend` DNS alias resolves, and direct `/health` plus authenticated category requests return 200. Nginx also maps the browser namespace correctly. The only first meaningful Storefront exception after the reproduced `/categories/dog` request is `DYNAMIC_SERVER_USAGE`; the sole request-header read on that route is `headers()` in the `Promise.all` that follows the category prefetches. The repair must express the route's request-time rendering intent rather than treating a transport-success response as an application-data failure.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront lint` -- expected: no new route diagnostics (record pre-existing tooling blocker if present).
- `pnpm --filter @petshop/storefront build` -- expected: production Storefront build completes with the corrected route configuration.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**
- Before and after targeted rollout, request `/`, `/categories/dog`, `/categories/dog?category=dog-food`, and an existing product route; inspect the Storefront log immediately after requests for SSR/API exceptions.
