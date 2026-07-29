---
id: SPEC-unified-same-origin-api-routing
companions:
  - routing-contract.md
  - ../../planning-artifacts/architecture/architecture-pet-shop-2026-07-28/ARCHITECTURE-SPINE.md
sources: []
---

> **Canonical contract.** This SPEC and its companions are the complete implementation and validation contract.

# Unified Same-Origin API Routing

## Why

Browser bundles and requests currently depend on deploy-specific Medusa and MinIO origins. Establish one stable public contract while preserving internal service networking, authentication, content safety, storage operations, and payment compatibility.

## Capabilities

- **CAP-1**
  - **intent:** Browsers can reach internal project services and public media through stable same-origin namespaces.
  - **success:** Medusa Store API traffic uses `/api/commerce/store/*`, raw browser-safe content uses `/api/content/*`, Next-owned APIs use `/api/app/*`, and public media uses `/media/*`; no internal host is present in browser configuration or requests.
- **CAP-2**
  - **intent:** Server rendering and server orchestration can reach Medusa and Strapi directly.
  - **success:** Server commerce and content requests use validated absolute internal URLs and fail clearly when configuration is missing or invalid.
- **CAP-3**
  - **intent:** Operators can route the same public contract in development and production without a generic proxy.
  - **success:** Next.js development rewrites and the production edge preserve paths, queries, methods, bodies, statuses, cookies, authorization, and media validators/ranges.
- **CAP-4**
  - **intent:** Existing application APIs and registered integrations continue working during namespace migration.
  - **success:** Canonical handlers are reachable below `/api/app/*`; compatibility paths retain blog, view-count, and Strapi webhook behavior.
- **CAP-5**
  - **intent:** Existing and new public media can render through same-origin paths without corrupting external or signed URLs.
  - **success:** Known Medusa/Strapi media becomes `/media/commerce/*` or `/media/content/*`; already-relative URLs and query strings survive; external and signed URLs remain unchanged.
- **CAP-6**
  - **intent:** Commerce, authentication, CMS publication, and storage behavior survive the routing migration.
  - **success:** OTP, JWT/cart cookies, cart, account, checkout, payment, wallet, callbacks, React Query, published-only Strapi mapping, S3 providers, and credentials retain their existing contracts.

## Constraints

- Public destinations are fixed trusted services; no request may select an arbitrary target, and raw `/api/content` exposes only explicit browser-safe content resources.
- Production commerce, content, and public MinIO traffic must terminate at the existing edge, not Next.js.
- Server-only URLs, Strapi tokens, and MinIO credentials must not use `NEXT_PUBLIC_*`.
- Payment, wallet, OTP, webhook, and revalidation routes retain compatibility; OpenAPI and business workflows do not change.
- MinIO public delivery and S3/presigned operations remain separate; signed URLs are never rewritten.
- Existing service, React Query key, cache invalidation, error normalization, timeout, locale, and publishable-key behavior is preserved.

## Non-goals

- Changing Medusa/Strapi API response contracts, CORS consumers, payment gateways, database records, bucket policies, CMS schemas, or business logic.
- Exposing Strapi Admin, MinIO Admin, private buckets, draft content, or a generic proxy.
- Selecting a production web server when its actual configuration is absent from the repository.

## Success signal

Development and production-equivalent probes route each namespace to its owner; browser traffic contains no internal service origins; server traces use internal absolute URLs; focused routing/media tests and affected application checks pass without callback, auth, content, or storage regressions.

## Open Questions

- Where is the actual production reverse-proxy configuration? Repository inspection found none, so its native validation and deployment edit remain blocked until supplied.
