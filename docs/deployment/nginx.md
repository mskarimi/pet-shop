# Nginx edge

For certificate maintenance, use the [automatic TLS renewal procedure](tls-renewal.md). The [2026-11-15 audit](tls-renewal-audit-2026-11-15.md) records the initial investigation and dated remediation status.

The Application deployer renders `docker/nginx/templates/bootstrap.conf.template` for HTTP/ACME and `docker/nginx/templates/production.conf.template` for HTTPS. `app.conf.template` is a separate restricted single-domain template, not the multi-domain deployment configuration. The official Nginx image substitutes deployment variables only, preserving Nginx request variables such as `$host` and `$request_uri`; it never embeds an infrastructure address in the image.

| Public path | Upstream/path |
| --- | --- |
| `/`, `/api/app/*` | `storefront:8000` |
| `/api/commerce/store/*` | `backend:9000/store/*` |
| `/api/commerce/payment/*` | `backend:9000/payment/*` (required callback surface) |
| `/api/content/articles/*` | `cms:1337/api/articles/*` |
| `/api/content/categories/*` | `cms:1337/api/categories/*` |
| `/media/commerce/*` | configured MinIO host / `pet-shop-medusa/*` |
| `/media/content/*` | configured MinIO host / `pet-shop-strapi/*` |
| `/media/medusa/*`, `/media/strapi/*` | existing fixed-bucket compatibility aliases |

Other main-domain commerce/content/media paths return `404`; the direct CMS domain remains the Strapi Admin surface, while MinIO Console has no public proxy route. Media permits only GET/HEAD. Service proxies preserve query strings, request bodies, `Authorization`, `Cookie`, `Set-Cookie`, and forwarding headers; media intentionally hides upstream `Set-Cookie` while preserving range requests, ETag, and Last-Modified. It uses no public cache override, so mutable object keys are safe. The Nginx boundary replaces client-provided `X-Forwarded-For` with its direct peer address; configure a trusted-proxy real-IP policy separately before placing another proxy in front of it.

## Ownership and precedence

Next.js handles local development rewrites, including the fixed SEP callback in development and test modes. [Online payment configuration](../flows/online-payment.md) In production, Nginx owns the same external paths before its final `location /` Storefront fallback, so matching browser traffic does not traverse Next.js. The production locations reproduce the development transformations:

| Incoming path | Production upstream path |
| --- | --- |
| `/api/commerce/store/:path*` | `backend:9000/store/:path*` |
| `/api/content/articles/:path*` | `cms:1337/api/articles/:path*` |
| `/api/content/categories/:path*` | `cms:1337/api/categories/:path*` |
| `/media/commerce/:path*` | fixed Medusa bucket `/:path*` |
| `/media/content/:path*` | fixed Strapi bucket `/:path*` |

The exact no-suffix locations cover every zero-segment wildcard form: `/api/commerce/store`, `/api/content/articles`, `/api/content/categories`, `/media/commerce`, and `/media/content`. Trailing-slash `proxy_pass` locations replace only the public responsibility prefix and retain wildcard suffixes and query strings. `/api/app/*`, `/_next/*`, App Router pages, and other Storefront traffic remain Storefront-owned. Direct panel and CMS domains continue to target their respective upstreams. The media proxy uses the private storage endpoint only; it does not expose MinIO, its credentials, or a bucket-selecting public path.

HTTP redirects to HTTPS except `/healthz` and the HTTP ACME challenge locations. Mount host-managed certificates read-only and set `SSL_CERTIFICATE_PATH`/`SSL_CERTIFICATE_KEY_PATH` to their in-container paths. Set `MINIO_PROXY_SCHEME=https` unless private-network policy explicitly permits HTTP. On Application, the protected environment is `/opt/pet-shop-application/runtime/.env.runtime`; do not substitute a local example environment. The dedicated [TLS renewal helper](tls-renewal.md) renews the existing certificate, runs `nginx -t` in the running Nginx container, reloads gracefully only when needed, and verifies each origin hostname against the certificate on disk. After recovery also validate public TLS for all four hostnames and main-domain `/healthz`. Do not run a full deployment or create a second Nginx container for certificate maintenance.

## CSP violation reports

Storefront and Medusa keep CSP in report-only mode and submit reports to the same-origin `/_csp/report` endpoint. Strapi keeps its own policy. The collector accepts Reporting API and legacy CSP JSON, limits request size and rate, and writes sanitized violation summaries to the Application VPS journal. The journal retains records across Nginx container replacement. Use `sudo journalctl -t pet_shop_csp -o cat` to inspect them and match the response `X-Request-ID` to a logged report. Reports are browser-supplied diagnostics. The collector omits document URLs, resource URLs, and script samples.
