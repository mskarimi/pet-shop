---
title: 'Unified same-origin API routing'
type: 'refactor'
created: '2026-07-28'
status: 'in-review'
review_loop_iteration: 0
baseline_commit: '462524e91da3330a21cd36a55f1d32800192b012'
context:
  - '{project-root}/_bmad-output/specs/spec-unified-same-origin-api-routing/SPEC.md'
  - '{project-root}/_bmad-output/specs/spec-unified-same-origin-api-routing/routing-contract.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-pet-shop-2026-07-28/ARCHITECTURE-SPINE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Browser commerce and media depend on deploy-specific absolute origins, shared commerce code does not distinguish browser and server destinations, and Next-owned APIs occupy unnamespaced paths.

**Approach:** Establish fixed same-origin browser namespaces, validated internal server origins, development-only Next rewrites, canonical `/api/app` handlers with compatibility routes, and one safe public-media normalizer. Preserve existing services, queries, authentication, CMS mapping, storage providers, callbacks, and API contracts.

## Boundaries & Constraints

**Always:** Browser commerce resolves to `/api/commerce`; raw browser-safe Article/Category content to an explicit `/api/content` allowlist; Next handlers to `/api/app`; media to fixed `/media/commerce` or `/media/content`. Server requests require absolute internal URLs. Preserve Axios interceptors/timeout/errors/serializer, SDK behavior, React Query keys/invalidation, Next cookie ownership and bearer conversion, published-only Strapi mapping, S3 endpoints, CORS, and callback paths. Keep production service/media routing at the edge.

**Ask First:** Any database URL mutation; callback/webhook registration change; CORS/auth weakening; bucket policy change; generic proxy; new dependency; or production proxy edit without the actual deployed configuration. The production edge file is currently absent and must be supplied before that acceptance gate can pass.

**Never:** Expose internal hosts, Strapi tokens, or MinIO credentials through `NEXT_PUBLIC_*`; proxy Strapi Admin or MinIO Admin; route production service traffic through Next; rewrite signed URLs; duplicate API clients/hooks; change OpenAPI/business logic; or perform blind URL replacement.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Browser bases | Browser runtime | `/api/commerce`, `/api/content` | No internal env lookup |
| Server bases | Valid absolute internal env | Normalized absolute origin | Missing/relative/credentialed URL throws a named config error |
| Development proxy | Nested path, query, any HTTP method | Static trusted destination with prefix translated once | Production returns no external rewrites |
| Media compatibility | Known legacy origin, relative key, `/media/*` | Correct relative media namespace; query preserved | Missing returns null |
| External/signed media | Third-party origin or S3 signature query | Input unchanged | Never modify signature host/path/query |
| Existing app API | New and legacy handler paths | Same status/body/cache/security behavior | Compatibility path invokes the canonical handler |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/lib/api/config.ts`, `client.ts`, `src/lib/config.ts` -- shared Axios and server-only SDK base selection.
- `apps/storefront/src/lib/strapi/client.ts`, `media.ts` -- server-only content origin and canonical mapping/media boundary.
- `apps/storefront/src/lib/blog/*.ts`, `src/app/api/**/route.ts` -- browser app-API callers and compatibility-sensitive handlers.
- `apps/storefront/next.config.js`, `check-env-variables.js`, `.env.template` -- development rewrites and server-only configuration contract.
- `apps/backend/medusa-config.ts`, `.env.template`; `apps/cms/config/plugins.ts`, `.env.example` -- S3 endpoint versus public-delivery URL contract.
- App documentation indexes and canonical environment/routing/media guides -- durable operations and compatibility rules.

## Tasks & Acceptance

**Execution:**
- [x] Add typed URL/media resolvers and focused Node tests for bases, validation, legacy/external/signed media, queries, and static rewrite targets.
- [x] Configure development-only commerce/content/two-bucket media rewrites with normalized destinations and no arbitrary target input.
- [x] Switch Axios and the server-only SDK/Strapi boundary to the new bases without changing service or query behavior.
- [x] Add canonical `/api/app` handlers, update browser callers, and preserve existing handler paths including the Strapi webhook.
- [x] Normalize mapped Strapi and rendered Medusa media; update environment templates while keeping S3 provider endpoints/credentials unchanged.
- [x] Update compact canonical storefront/backend/CMS docs and record the external production-edge blocker.

**Acceptance Criteria:**
- Given browser and server execution, when internal services are requested, then each uses its required relative or absolute boundary and browser output contains no internal origin.
- Given existing commerce/content/app/media consumers, when the migration is exercised, then methods, bodies, queries, statuses, cookies, headers, cache behavior, mapping, and signed URLs remain compatible.
- Given the actual production edge configuration, when fixed routes and required headers/limits are added, then its native syntax validation passes and service/media traffic bypasses Next.
- Given the completed diff, when focused tests, storefront lint/TypeScript/build, affected backend/CMS checks, and `git diff --check` run, then all pass or each unavailable external check is explicitly reported.

## Spec Change Log

- 2026-07-29: Adversarial review narrowed commerce proxying to `/store/*`, hardened media responsibility/origin handling and bucket validation, and corrected the verification record. Production edge validation remains unresolved, so status stays `in-review`.

## Design Notes

Two public buckets are exposed through responsibility labels rather than bucket-selecting input: `/media/commerce/:path*` and `/media/content/:path*`. Provider public bases remain absolute application URLs; rendering normalizes them to relative paths. Raw Strapi proxying is allowlisted to Article/Category resources and does not replace the existing mapped blog boundary; browser blog features use `/api/app/blog/*` so private fields, drafts, and Strapi wire shapes remain server-owned.

## Verification

**Commands:**
- `node --experimental-strip-types --test apps/storefront/scripts/test-same-origin-routing.mjs` -- passed 5/5 focused test groups.
- `corepack pnpm --filter @petshop/storefront lint` -- blocked before analysis by the existing `eslint-config-next/core-web-vitals` ESM resolution failure.
- `corepack pnpm --filter @petshop/storefront exec tsc --noEmit` -- blocked by existing TypeScript 6 deprecation diagnostics; with `--ignoreDeprecations 6.0`, only documented pre-existing source diagnostics remain.
- `corepack pnpm --filter @petshop/storefront build` -- compiled the new configuration/routes, then failed page-data collection because Medusa was unavailable at `127.0.0.1:9000`.
- `corepack pnpm --filter @petshop/backend build` and `corepack pnpm --filter cms build` -- passed.
- Production edge native validation and live integration probes -- blocked because the deployed reverse-proxy configuration and running service stack are absent.
- `git diff --check` -- passed.

**Manual checks (if no CLI):**
- Inspect browser network/bundles, server logs, auth/cart/account/checkout/payment/wallet/blog/media flows, webhook compatibility, range/content headers, and external callback redirects. After the production edge file is supplied, add its native validation command before implementation.

## Suggested Review Order

**Routing boundaries**

- Start with the fixed development routes and production bypass.
  [`routing-config.js:50`](../../apps/storefront/routing-config.js#L50)

- Verify browser-relative and server-internal base selection.
  [`urls.ts:50`](../../apps/storefront/src/lib/routing/urls.ts#L50)

- Confirm Next delegates rewrites without owning production service traffic.
  [`next.config.js:50`](../../apps/storefront/next.config.js#L50)

**API and compatibility**

- Check the existing Axios client receives only the new base resolver.
  [`config.ts:1`](../../apps/storefront/src/lib/api/config.ts#L1)

- Review the canonical application-owned blog namespace.
  [`route.ts:1`](../../apps/storefront/src/app/api/app/blog/listing/route.ts#L1)

- Verify the externally registered revalidation path remains compatible.
  [`route.ts:1`](../../apps/storefront/src/app/api/strapi/revalidate/route.ts#L1)

**Media and storage**

- Review exact-origin normalization and signed/external URL preservation.
  [`public-url.ts:58`](../../apps/storefront/src/lib/media/public-url.ts#L58)

- Confirm Strapi media normalization stays at the server mapping boundary.
  [`media.ts:12`](../../apps/storefront/src/lib/strapi/media.ts#L12)

- Verify public delivery changed without altering the Medusa S3 endpoint.
  [`.env.template:31`](../../apps/backend/.env.template#L31)

**Operations and verification**

- Read the production-edge contract and unresolved deployment prerequisite.
  [`service-routing.md:1`](../../apps/storefront/docs/platform/service-routing.md#L1)

- Check focused URL, rewrite, and media regression coverage.
  [`test-same-origin-routing.mjs:1`](../../apps/storefront/scripts/test-same-origin-routing.mjs#L1)

- Review the browser-safe versus server-only environment contract.
  [`.env.template:1`](../../apps/storefront/.env.template#L1)
