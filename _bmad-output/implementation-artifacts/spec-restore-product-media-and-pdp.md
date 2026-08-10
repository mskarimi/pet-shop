---
title: 'Restore product media and detail-page rendering'
type: 'bugfix'
created: '2026-08-10'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'c0282eddfd40df7d94985786d6dfcdb361836fcf'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/docs/deployment/policy.md'
  - '{project-root}/apps/storefront/docs/platform/service-routing.md'
  - '{project-root}/apps/storefront/docs/platform/server-client-boundaries.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Production product images render a path for a nonexistent MinIO key, and valid product detail pages return HTTP 500. Fresh, independent probes prove the image failure is a Storefront media-normalization defect and the page failure is Next.js static/dynamic rendering conflict; neither is a MinIO outage nor a Medusa publishable-key/sales-channel failure.

**Approach:** Preserve the private MinIO/Nginx topology and current Store API relationship. Normalize deployed Medusa/Strapi compatibility URL prefixes to the existing public responsibility paths, and make the product route explicitly request-rendered, matching the established category route pattern.

## Boundaries & Constraints

**Always:** Keep browser media same-origin and MinIO private; retain the fixed Nginx bucket mapping and existing Storefront API/data layers. Product metadata and page data must keep using the shared server wrappers and must propagate actual commerce-data failures. Use the current dynamic category-route convention, preserve 404 behavior for missing products, RTL/i18n, and React Query hydration.

**Ask First:** Any Nginx, backend, deployment-runtime, database, sales-channel/key, bucket-policy, credential, or Infrastructure change; any production deployment.

**Never:** Expose MinIO, add a media service/key/channel, hard-code a private IP/domain, bypass the normalizer/API client, disable image optimization globally, swallow required product errors, or alter Product/Store API contracts.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Deployed Medusa URL | Trusted `https://<store>/media/medusa/<key>` | Normalizes to `/media/commerce/<key>` without changing query/hash. | Empty keys still return `null`. |
| Deployed Strapi URL | Trusted `https://<store>/media/strapi/<key>` | Normalizes to `/media/content/<key>` without cross-bucket routing. | A responsibility mismatch returns `null`. |
| Valid PDP | A request where server product lookup accesses request cookies | Product route is request-rendered and returns product HTML instead of `DYNAMIC_SERVER_USAGE`. | Missing product remains `notFound`; real API errors remain observable. |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/lib/media/public-url.ts` -- centralized trusted legacy/public media URL normalization; currently omits `medusa`/`strapi` aliases.
- `apps/storefront/scripts/test-same-origin-routing.mjs` -- existing Node regression harness for media normalization and proxy responsibility.
- `apps/storefront/src/app/(main)/products/[handle]/page.tsx` -- PDP metadata and SSR prefetch path; implicit static behavior conflicts with cookie-backed Store calls.
- `apps/storefront/src/app/(main)/categories/[category]/page.tsx` -- established `force-dynamic` route convention.
- `docker/nginx/templates/production.conf.template` -- verified healthy aliases/fixed-bucket mappings; not changed.
- `apps/backend/src/deployment/bootstrap-storefront-publishable-key.ts` -- verified idempotent key/channel bootstrap; not changed.

## Active Implementation Constraints

- Affected application: Storefront only. Apply root and Storefront `AGENTS.md`, service-routing, server/client-boundary, and deployment-policy rules.
- Medusa product media uses a private S3 endpoint with `forcePathStyle`; deployed public URLs are `https://<main-domain>/media/medusa/<key>`. Browser output must use `/media/commerce/<key>`.
- Current production `/store/regions` and `/store/products` both return HTTP 200 with the protected Storefront key; no backend relationship repair or OpenAPI update is in scope.
- Run the focused routing test, Storefront lint/build, Nginx routing-contract test, `git diff --check`, and a secret scan. Do not deploy.

## Tasks & Acceptance

**Execution:**
- [x] `apps/storefront/src/lib/media/public-url.ts` -- strip same-responsibility `/media/medusa` and `/media/strapi` compatibility prefixes before building canonical commerce/content paths -- prevents bucket keys from acquiring an extra path prefix.
- [x] `apps/storefront/scripts/test-same-origin-routing.mjs` -- add trusted absolute compatibility-prefix and cross-responsibility regression assertions -- locks the public media contract.
- [x] `apps/storefront/src/app/(main)/products/[handle]/page.tsx` -- declare the route request-rendered using the existing category-route convention -- prevents cookie-backed product SSR from being treated as static generation.

**Acceptance Criteria:**
- Given the representative stored Medusa image URL, when Storefront renders it, then its browser source is `/media/commerce/<key>` and the existing public media proxy responds with the original image content.
- Given a trusted Strapi compatibility URL or mismatched responsibility prefix, when normalized, then it reaches only its fixed correct bucket or is rejected, respectively.
- Given the representative valid product handle, when metadata and page body run, then product-page SSR no longer emits `DYNAMIC_SERVER_USAGE` and Store API calls retain existing headers and behavior.

## Spec Change Log

## Design Notes

Production evidence at 2026-08-10: the stored URL is `https://pawsland.ir/media/medusa/<key>`, the rendered source is `/media/commerce/media/medusa/<key>` (404 `NoSuchKey`), while `/media/medusa/<key>` and `/media/commerce/<key>` both return the same `200 image/png`. Private Application-to-MinIO object access is also `200`. Separately, `/products/milk-bottle-zistaar` is fresh `500` with `DYNAMIC_SERVER_USAGE`; the exact protected key yields `200` for `/store/regions` and `/store/products`.

## Verification

**Commands:**
- `node --experimental-strip-types apps/storefront/scripts/test-same-origin-routing.mjs` -- expected: all routing/normalization tests pass.
- `pnpm --filter @petshop/storefront lint` -- expected: no lint errors.
- `pnpm --filter @petshop/storefront build` -- expected: production route build succeeds.
- `node scripts/deploy/application/tests/test-nginx-routing-contract.mjs` -- expected: fixed public media route contract remains valid.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**
- Inspect production only after a separately authorized rollout: homepage/category/PDP media sources use the canonical same-origin path; the representative PDP returns 200 and Storefront logs have no fresh `DYNAMIC_SERVER_USAGE` for it.

## Suggested Review Order

**Media responsibility boundary**

- Normalize only same-responsibility compatibility aliases; reject paths that would cross fixed buckets.
  [`public-url.ts:33`](../../apps/storefront/src/lib/media/public-url.ts#L33)

**PDP rendering mode**

- Match the request-rendered category-route convention for cookie-backed product server calls.
  [`page.tsx:14`](../../apps/storefront/src/app/(main)/products/[handle]/page.tsx#L14)

**Regression coverage**

- Lock alias normalization, query/hash retention, and cross-responsibility rejection.
  [`test-same-origin-routing.mjs:153`](../../apps/storefront/scripts/test-same-origin-routing.mjs#L153)
