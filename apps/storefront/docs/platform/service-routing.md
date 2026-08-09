# Service routing

Browser-owned internal traffic uses same-origin responsibility paths; server code uses validated internal origins.

| Public path | Owner | Development | Production |
| --- | --- | --- | --- |
| `/api/commerce/store/*` | Medusa Store API | Next rewrite | Edge proxy, prefix translated |
| `/api/content/{articles,categories}/*` | Raw published Strapi REST allowlist | Next rewrite to `/api/*` | Edge allowlist, prefix translated |
| `/api/app/*` | Next handlers | Next | Storefront upstream |
| `/media/commerce/*` | Medusa public bucket | Next rewrite | Edge GET/HEAD to fixed bucket |
| `/media/content/*` | Strapi public bucket | Next rewrite | Edge GET/HEAD to fixed bucket |

`next.config.js` and its rewrite definitions are intentionally unchanged: the existing routing configuration activates them for development, where Next remains the local proxy and no local Nginx is required. Production receives the same commerce/content/media paths at Nginx first, before the Storefront catch-all in [`production.conf.template`](../../../../docker/nginx/templates/production.conf.template). Thus those requests do not traverse Next.js even though the rewrite configuration remains present. Service proxies preserve methods, bodies, statuses, query strings, `Cookie`, `Authorization`, `Set-Cookie`, content headers, and forwarding headers; media preserves validators and conditional/range requests but intentionally hides upstream `Set-Cookie`. It must not expose Strapi Admin on the main domain, MinIO Admin, other buckets/resources, or a caller-selected upstream. See the [deployment edge guide](../../../../docs/deployment/nginx.md).

## Boundaries

- Browser commerce uses `/api/commerce` and only the Medusa `/store/*` surface is proxied; Admin and unrelated Medusa routes are not exposed. Browser blog features use mapped `/api/app/blog/*`. Raw `/api/content` is limited to Article/Category, relies on the Strapi public role for read-only published access, and never carries a Strapi token.
- Server Medusa and Strapi calls require credential-free absolute `MEDUSA_INTERNAL_URL` and `STRAPI_INTERNAL_URL`; relative URLs and public-domain detours are invalid.
- Canonical Next handlers live under `/api/app`. `/api/blog/*` and `/api/strapi/revalidate` remain compatibility routes; payment/wallet callbacks are unchanged.
- Next host-only `_medusa_jwt` and `_medusa_cart_id` cookies remain HTTP-only, `SameSite=Strict`, and production-secure. Browser Axios keeps credentials; server calls convert JWT to bearer as before.
- Public object rendering normalizes trusted legacy URLs to `/media/commerce/*` or `/media/content/*`. External and signed URLs are unchanged. S3 SDK, multipart, presigned, provider, and admin operations continue through dedicated storage endpoints.

## Local configuration and validation

Set the internal origins, `MINIO_PUBLIC_INTERNAL_URL`, and both fixed bucket variables from `.env.template`; start Medusa, Strapi, MinIO, then storefront. Probe nested/query GETs and a non-GET commerce request, both canonical and legacy app routes, and GET/HEAD/range media. Verify browser requests contain no internal origins and server logs show internal origins. Production readiness requires rendered Nginx syntax validation and live auth/cart/checkout/payment/wallet/blog/media probes.
