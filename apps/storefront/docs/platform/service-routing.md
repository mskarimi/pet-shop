# Service routing

Browser-owned internal traffic uses same-origin responsibility paths; server code uses validated internal origins.

| Public path | Owner | Development | Production |
| --- | --- | --- | --- |
| `/api/commerce/store/*` | Medusa Store API | Next rewrite | Edge proxy, prefix translated |
| `/api/content/{articles,categories}/*` | Raw published Strapi REST allowlist | Next rewrite to `/api/*` | Edge allowlist, prefix translated |
| `/api/app/*` | Next handlers | Next | Storefront upstream |
| `/media/commerce/*` | Medusa public bucket | Next rewrite | Edge GET/HEAD to fixed bucket |
| `/media/content/*` | Strapi public bucket | Next rewrite | Edge GET/HEAD to fixed bucket |

`next.config.js` enables external rewrites only in development. Production must route commerce/content/media directly at the deployed edge; its configuration is not in this repository and remains a deployment prerequisite. The edge must preserve methods, bodies, statuses, query strings, `Cookie`, `Authorization`, `Set-Cookie`, content headers, validators, conditional/range requests, and trusted forwarding headers. It must configure upload limits/timeouts where needed and must not expose Strapi Admin, MinIO Admin, other buckets/resources, or a caller-selected upstream.

## Boundaries

- Browser commerce uses `/api/commerce` and only the Medusa `/store/*` surface is proxied; Admin and unrelated Medusa routes are not exposed. Browser blog features use mapped `/api/app/blog/*`. Raw `/api/content` is limited to Article/Category, relies on the Strapi public role for read-only published access, and never carries a Strapi token.
- Server Medusa and Strapi calls require credential-free absolute `MEDUSA_INTERNAL_URL` and `STRAPI_INTERNAL_URL`; relative URLs and public-domain detours are invalid.
- Canonical Next handlers live under `/api/app`. `/api/blog/*` and `/api/strapi/revalidate` remain compatibility routes; payment/wallet callbacks are unchanged.
- Next host-only `_medusa_jwt` and `_medusa_cart_id` cookies remain HTTP-only, `SameSite=Strict`, and production-secure. Browser Axios keeps credentials; server calls convert JWT to bearer as before.
- Public object rendering normalizes trusted legacy URLs to `/media/commerce/*` or `/media/content/*`. External and signed URLs are unchanged. S3 SDK, multipart, presigned, provider, and admin operations continue through dedicated storage endpoints.

## Local configuration and validation

Set the internal origins, `MINIO_PUBLIC_INTERNAL_URL`, and both fixed bucket variables from `.env.template`; start Medusa, Strapi, MinIO, then storefront. Probe nested/query GETs and a non-GET commerce request, both canonical and legacy app routes, and GET/HEAD/range media. Verify browser requests contain no internal origins and server logs show internal origins. Production readiness additionally requires the actual edge config, native syntax validation, and live auth/cart/checkout/payment/wallet/blog/media probes.
