# Routing Contract

## Active Implementation Constraints

- Affected applications: storefront routing/clients/handlers/media; backend and CMS environment/public-media configuration; external production edge configuration is missing.
- Instructions reviewed: root plus each app `AGENTS.md`; storefront Next.js/TypeScript/code-review skills; BMAD project-rule enforcement.
- Documentation reviewed: repository architecture/API/testing; storefront architecture, blog, API, React Query, boundary, routing, environment, security, testing, and documentation guides; backend architecture/OpenAPI/docs rules; CMS architecture/API/auth/media/operations/docs rules.
- Architecture and local patterns: one Axios client/service set, server-only Medusa SDK/data wrappers, server-only Strapi mapper, Next-owned mapped blog handlers, Next-owned JWT/cart cookies, two MinIO S3 providers/buckets.
- Implementation constraints: change bases and routing only; retain service methods, query keys, cache behavior, response mapping, callbacks, tokens, CORS, and S3 endpoints.
- Validation: focused Node tests, storefront ESLint/TypeScript/build, backend/CMS build when their config changes, configuration probes, and `git diff --check`; report unavailable production-edge validation.

## Current-State Inventory

| Class | Current owner and usage | Migration |
| --- | --- | --- |
| Browser commerce | Shared Axios uses `NEXT_PUBLIC_MEDUSA_BACKEND_URL`; React Query calls typed services | Base becomes `/api/commerce` |
| Server commerce | Shared Axios services and server-only Medusa SDK use the public variable | Base becomes validated `MEDUSA_INTERNAL_URL` |
| Server content | `src/lib/strapi` uses `STRAPI_API_URL` and optional token | Rename to validated `STRAPI_INTERNAL_URL`; retain temporary server-only fallback only if documented |
| Browser content | Mapped blog JSON from `/api/blog/*`; no direct Strapi wire response | Move canonical mapped endpoints to `/api/app/blog/*`; `/api/content/*` remains raw proxy namespace |
| Next APIs | Five blog handlers plus `/api/strapi/revalidate` | Canonical `/api/app/*`; old paths remain compatibility handlers |
| Public media | Medusa `MINIO_FILE_URL`; Strapi `MINIO_STRAPI_FILE_URL`; absolute MinIO origins | `/media/commerce/*` and `/media/content/*` plus one compatibility normalizer |
| S3 operations | Medusa File Module and Strapi AWS-S3 provider use `MINIO_ENDPOINT`, path-style, credentials | Unchanged |
| External URLs | Jibimo callbacks/redirects, third-party/static assets | Unchanged; absolute where the external system requires it |

## Route and Boundary Decision

| Public path | Owner | Development | Production |
| --- | --- | --- | --- |
| `/api/commerce/store/:path*` | Medusa Store API | Next rewrite to `MEDUSA_INTERNAL_URL/store/:path*` | Edge translates `/api/commerce/store/` to Medusa `/store/` |
| `/api/content/{articles|categories}/:path*` | Browser-safe Strapi REST allowlist | Next rewrites to `STRAPI_INTERNAL_URL/api/{resource}/:path*` | Edge allows only these resources, strips `/api/content/`, and proxies to Strapi `/api/` |
| `/api/app/:path*` | Next Route Handlers | Next filesystem routing | Edge sends to storefront |
| `/media/commerce/:path*` | Public Medusa bucket | Next rewrite to `MINIO_PUBLIC_INTERNAL_URL/MINIO_MEDUSA_BUCKET/:path*` | Edge proxies only this fixed bucket |
| `/media/content/:path*` | Public Strapi bucket | Next rewrite to `MINIO_PUBLIC_INTERNAL_URL/MINIO_STRAPI_BUCKET/:path*` | Edge proxies only this fixed bucket |
| `/*` | Next storefront | Next | Edge sends to storefront |

Browser request: relative public path. Server request: validated internal absolute URL. Raw Strapi remains a wire contract; mapped/published blog JSON remains an application API. Strapi auth, users, upload, admin, preview, and non-allowlisted resources are unavailable through `/api/content`.

## Authentication and Cookies

- Next owns `_medusa_jwt` and `_medusa_cart_id` as host-only, HTTP-only, `SameSite=Strict`, production-secure cookies.
- Authenticated server requests convert `_medusa_jwt` to bearer authorization. Browser Axios retains credentials, locale, publishable key, timeout, serializer, and error normalization.
- The edge forwards `Cookie` and `Authorization` and preserves upstream `Set-Cookie`; it must not introduce internal `Domain` attributes. Existing Medusa CORS remains for Admin/direct development consumers.
- Validate OTP request/verify, session persistence, logout, cart, account, checkout, wallet, and callback flows. Same-origin routing does not justify weaker cookie or CORS settings.

## MinIO Rules

- Fixed media subpaths prevent arbitrary bucket access. Public routes support anonymous GET/HEAD only and preserve content type, `ETag`, `Last-Modified`, conditional requests, and ranges.
- `MINIO_ENDPOINT`, credentials, path-style settings, provider uploads/deletes, admin, multipart, and presigned operations bypass `/media`. Provider public bases stay absolute application URLs ending in `/media/commerce` or `/media/content`; browser rendering normalizes them to relative paths.
- The normalizer accepts missing media, already-relative `/media/*`, relative keys, Strapi `/uploads/*`, and absolute URLs from configured legacy public origins. It preserves query strings and external URLs.
- Any URL carrying S3 signature query parameters is returned unchanged. Never change a signed URL after signing.
- Use immutable caching only for immutable/versioned keys; current overwrite behavior is unproven, so the production edge must use revalidation-safe caching until verified.

## Migration Order

1. Add validated URL/media resolvers and focused tests.
2. Add development-only rewrites.
3. Add the actual production edge routes when its configuration is supplied.
4. Switch shared commerce Axios and server-only SDK bases.
5. Rename Strapi internal configuration without changing mapper/query behavior.
6. Add canonical `/api/app` handlers, update browser callers, retain compatibility handlers.
7. Normalize public media at the existing Strapi boundary and shared rendering boundaries; update provider public URL templates.
8. Remove active `NEXT_PUBLIC_MEDUSA_BACKEND_URL` use; document legacy media-origin compatibility.
9. Validate routes, auth, non-GET behavior, callbacks, media, builds, and edge syntax.

## Rollback

- Revert storefront bases, rewrites, handler callers, and media normalizer while leaving compatibility handlers in place.
- Restore prior provider public URL variables; do not mutate or delete stored objects or database URL records.
- Revert edge locations atomically to the previous configuration and reload only after native syntax validation.
- Payment/wallet callbacks require no rollback registration because their paths do not change.

## Risks

- Missing production edge config blocks route-order, header, timeout, body-size, buffering, range, and native syntax validation.
- A shared browser/server bundle could leak or misresolve server configuration; tests and bundle inspection must verify only relative browser constants ship.
- Legacy media origins may be ambiguous; rewrite only configured trusted public origins and never arbitrary external URLs.
- Proxy prefix/trailing-slash mistakes can duplicate `/api` for Strapi or retain `/api/commerce` for Medusa.
- Cookie assumptions require live flow validation because Next owns the JWT cookie while Medusa receives bearer headers on server calls.

## Acceptance and Validation

- Given browser execution, commerce/content bases resolve to `/api/commerce` and `/api/content`; given server execution, missing/non-absolute internal URLs fail clearly.
- Given each rewrite, nested paths and queries reach the correct fixed service/bucket; `/api/app/*` remains Next-owned and no path can select a host, bucket, or non-allowlisted Strapi resource.
- Given legacy, relative, external, and signed media inputs, normalization follows the MinIO rules above.
- Given GET and mutation calls, methods, bodies, multipart/binary behavior, statuses, redirects, credentials, and error mapping remain unchanged.
- Inspect browser bundles/network, server logs, React Query keys, callbacks/webhooks, and OpenAPI snapshot; no backend API contract change is expected.
- Run focused tests; storefront lint, `tsc --noEmit`, and build; backend/CMS build if config changed; actual edge native validation; `git diff --check`.
