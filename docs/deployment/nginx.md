# Nginx edge

`docker/nginx/templates/app.conf.template` is rendered by the official Nginx image at container start. Its substitution filter replaces deployment variables only, preserving Nginx request variables such as `$host` and `$request_uri`; it never embeds an infrastructure address in the image.

| Public path | Upstream/path |
| --- | --- |
| `/`, `/api/app/*` | `storefront:8000` |
| `/api/commerce/store/*` | `backend:9000/store/*` |
| `/api/commerce/payment/*` | `backend:9000/payment/*` (required callback surface) |
| `/api/content/articles/*` | `cms:1337/api/articles/*` |
| `/api/content/categories/*` | `cms:1337/api/categories/*` |
| `/media/commerce/*` | configured MinIO host / `pet-shop-medusa/*` |
| `/media/content/*` | configured MinIO host / `pet-shop-strapi/*` |

Other commerce/content/media paths return `404`; Strapi Admin and MinIO Console have no public proxy route. Media permits only GET/HEAD. The template preserves query strings, request body, `Authorization`, `Cookie`, `Set-Cookie`, trusted forwarding headers, range requests, ETag, and Last-Modified. It uses no public cache override, so mutable object keys are safe. The Nginx boundary replaces client-provided `X-Forwarded-For` with its direct peer address; configure a trusted-proxy real-IP policy separately before placing another proxy in front of it.

HTTP redirects to HTTPS except local `/healthz`. Mount host-managed certificates (for example Certbot) read-only and set `SSL_CERTIFICATE_PATH`/`SSL_CERTIFICATE_KEY_PATH` to their in-container paths. Set `MINIO_PROXY_SCHEME=https` unless private-network policy explicitly permits HTTP. Validate with `docker compose --env-file .env.production -f compose.production.yml run --rm --no-deps nginx nginx -t` before rollout. After renewal, run `docker compose --env-file .env.production -f compose.production.yml exec nginx nginx -s reload`, then `health-check.sh` validates the public TLS endpoint.
