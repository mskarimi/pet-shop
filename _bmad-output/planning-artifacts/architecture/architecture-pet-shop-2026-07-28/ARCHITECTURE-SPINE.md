---
name: 'pet-shop-same-origin-routing'
type: architecture-spine
purpose: build-substrate
altitude: feature
paradigm: 'edge gateway with explicit client/server ports'
scope: 'Storefront-facing Medusa, Strapi, Next API, and public MinIO routing'
status: final
created: '2026-07-28'
updated: '2026-07-28'
binds: [CAP-1, CAP-2, CAP-3, CAP-4, CAP-5, CAP-6]
sources: []
companions:
  - ../../../specs/spec-unified-same-origin-api-routing/SPEC.md
  - ../../../specs/spec-unified-same-origin-api-routing/routing-contract.md
---

# Architecture Spine — Pet Shop Same-Origin Routing

## Design Paradigm

Edge gateway with explicit client/server ports. Browser adapters depend on stable same-origin namespaces; server adapters depend on validated internal service origins; the edge is the only production namespace translator.

## Invariants & Rules

### AD-1 — Public namespace ownership [ADOPTED]

- **Binds:** CAP-1, CAP-3, CAP-4
- **Prevents:** Medusa, Strapi, and Next handlers independently claiming generic `/api/*` paths.
- **Rule:** `/api/commerce/store/*` belongs to the Medusa Store API, `/api/content/{articles|categories}/*` to the browser-safe Strapi REST allowlist, `/api/app/*` to Next handlers, and `/media/*` to public objects. Medusa Admin and unrelated routes are not exposed through `/api/commerce`; Strapi auth, users, upload, admin, preview, and every non-allowlisted resource are not exposed through `/api/content`.

### AD-2 — Browser/server URL boundary [ADOPTED]

- **Binds:** CAP-1, CAP-2, CAP-6
- **Prevents:** Internal hosts entering browser bundles and relative URLs failing in server-side Node requests.
- **Rule:** Browser adapters return relative namespace paths; every server commerce path—including the direct cached regions fetch—and every server content path require absolute internal URLs without embedded credentials and fail before issuing a request when configuration is absent or invalid.

### AD-3 — One commerce service layer

- **Binds:** CAP-2, CAP-6
- **Prevents:** Duplicate Axios instances diverging in headers, timeout, serialization, errors, service methods, or React Query behavior.
- **Rule:** The existing Axios instance and typed services remain singular; a typed runtime resolver selects their base, while the server-only Medusa SDK uses the same validated internal origin.

### AD-4 — Content mapping remains server-owned [ADOPTED]

- **Binds:** CAP-1, CAP-4, CAP-6
- **Prevents:** Browser exposure of Strapi tokens, drafts, private author fields, or unstable wire shapes.
- **Rule:** Published blog data is fetched and mapped only in `src/lib/strapi`; browser blog clients call `/api/app/blog/*`. `/api/content/*` never implies permission to bypass mapping for existing blog features.

### AD-5 — Static media routes, separate S3 operations

- **Binds:** CAP-3, CAP-5, CAP-6
- **Prevents:** `/media` becoming an arbitrary bucket proxy or signed/S3 requests being invalidated by rewriting.
- **Rule:** `/media/commerce/*` and `/media/content/*` accept GET/HEAD only and map to fixed public buckets. They preserve status, content type/length, ranges, validators, conditional requests, and safe cache headers. Provider SDK, admin, multipart, and signed operations use dedicated storage endpoints, and URLs carrying `X-Amz-*`, `Signature`, or `AWSAccessKeyId` query parameters are immutable inputs.

### AD-6 — Production edge ownership

- **Binds:** CAP-3
- **Prevents:** Production service traffic being tunneled through Next.js or a guessed proxy implementation.
- **Rule:** Next external rewrites exist only in development. Production routing changes only in the actual deployed edge configuration and is incomplete until route precedence, exact prefix transforms, forwarded headers, body/time limits, buffering/ranges, upstream redirects/cookies, syntax, and live GET/HEAD/non-GET probes pass before an atomic reload.

### AD-7 — Compatibility before cleanup

- **Binds:** CAP-4, CAP-6
- **Prevents:** Registered webhooks, callbacks, cached clients, and persisted media URLs breaking during migration.
- **Rule:** Canonical handlers are `/api/app/blog/{homepage|listing|articles/[article]|articles/[article]/view|categories/[categorySlug]}` and `/api/app/strapi/revalidate`. The six existing `/api/blog/*` and `/api/strapi/revalidate` paths invoke the same handlers with identical methods, bodies, statuses, cache behavior, origin/secret checks, and timeouts. Payment/wallet callback paths, methods, query parameters, redirects, and idempotency do not change. Known legacy media origins normalize without database mutation.

### AD-8 — Exact proxy transforms and request identity

- **Binds:** CAP-1, CAP-3, CAP-6
- **Prevents:** Duplicate `/api`, retained public prefixes, spoofed client identity, or inconsistent auth between independently authored proxy configurations.
- **Rule:** Commerce translates exactly `/api/commerce/store/` to Medusa `/store/`; content strips `/api/content/` and appends the allowlisted remainder at Strapi `/api/`; media strips its responsibility prefix and appends the remainder after its fixed bucket. Query strings are byte-equivalent. The edge sets `Host`, `X-Real-IP`, `X-Forwarded-For`, and `X-Forwarded-Proto` from trusted connection state, forwards `Cookie` and `Authorization` without synthesizing bearer tokens, and preserves `Set-Cookie` while rejecting internal cookie domains. Next remains sole owner of `_medusa_jwt`; server orchestration gives explicit bearer authorization precedence.

### AD-9 — Media classification

- **Binds:** CAP-5
- **Prevents:** External assets being rewritten as internal media or legacy bucket prefixes leaking into canonical paths.
- **Rule:** Missing input returns null; `/media/*` is unchanged; signed URLs are unchanged; absolute URLs are rewritten only when their normalized origin exactly matches a configured legacy public origin; relative content `/uploads/*` and object keys use the caller-supplied responsibility; one configured bucket segment is removed before percent-encoding-safe path join; pathname and query are preserved; all other absolute URLs are external and unchanged. Provider `file_url`/`baseUrl` values remain absolute public application URLs ending in `/media/commerce` or `/media/content`, never relative storage configuration.

```mermaid
flowchart LR
  B[Browser] -->|relative| E[Same-origin edge]
  E -->|/api/commerce| M[Medusa]
  E -->|/api/content| S[Strapi REST]
  E -->|/api/app| N[Next handlers]
  E -->|fixed /media subpaths| O[MinIO public buckets]
  N -->|absolute internal| M
  N -->|absolute internal + token| S
  M -->|S3 endpoint| O
  S -->|S3 endpoint| O
```

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Public naming | Responsibility namespaces; paths never reveal container names or ports |
| Internal config | Server-only `*_INTERNAL_URL`; validated absolute HTTP(S), trailing slash removed |
| Prefix transform | Strip one public responsibility prefix; add no prefix for Medusa, exactly one `/api` for Strapi, and one fixed bucket for media |
| Auth | Next host-only cookies; explicit bearer wins on server; browser credentials retained; trusted edge supplies forwarding headers |
| Media | Relative render URLs, absolute provider public bases; configured exact legacy origins only; signed/external URLs unchanged |
| Compatibility | Canonical `/api/app`; old registered/existing paths re-export the same handler |
| Validation | Focused resolver/rewrite/media tests, app checks, browser/server observation, native edge validation |

## Stack

| Name | Version |
| --- | --- |
| Next.js | 15.5.20 |
| Medusa | 2.16.0 |
| Strapi | 5.46.1 |
| Axios | 1.18.0 |

## Structural Seed

```text
apps/storefront/
  src/lib/api/          # shared commerce client, services, typed routing resolver
  src/lib/strapi/       # server-only content port and mapping
  src/lib/media/        # public media normalization
  src/app/api/app/      # canonical Next-owned handlers
  next.config.js        # development-only fixed rewrites
production edge         # externally owned; fixed service and bucket routes
```

## Capability → Architecture Map

| Capability | Lives in | Governed by |
| --- | --- | --- |
| CAP-1 | browser clients and edge namespaces | AD-1, AD-2 |
| CAP-2 | shared commerce resolver, server SDK, Strapi client | AD-2, AD-3, AD-4 |
| CAP-3 | Next rewrites and production edge | AD-1, AD-5, AD-6, AD-8 |
| CAP-4 | `/api/app` handlers and compatibility routes | AD-1, AD-4, AD-7 |
| CAP-5 | media normalizer and fixed bucket routes | AD-5, AD-7, AD-9 |
| CAP-6 | existing auth/services/queries/providers/callbacks | AD-2 through AD-7 |

## Open Operational Dependency

- Actual production edge implementation is required by AD-6 and AD-8 but its configuration is absent from this repository. The feature cannot satisfy CAP-3 or be declared production-ready until that file is supplied, changed, syntax-checked, and probed.

## Deferred

- Removing compatibility handlers and legacy media origins: revisit after access logs and integration registrations show no remaining consumers.
- Immutable media caching: revisit only after object-key versioning or overwrite behavior is verified.
