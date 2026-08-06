# Production environment inventory

Runtime values are generated only by `scripts/production/generate-runtime-env.sh` from protected `/opt/pet-shop-application/.env.infrastructure` and `.env.production`. Never put values in this document or examples.

| Variable name | Consumed by | Required / phase | Public / secret | Source | Validation |
| --- | --- | --- | --- | --- | --- |
| `MEDUSA_DATABASE_URL` | backend `DATABASE_URL` | runtime required | secret | infrastructure | nonempty DB URL |
| `STRAPI_DATABASE_URL` | CMS `DATABASE_URL` | runtime required | secret | infrastructure | nonempty DB URL |
| `MEDUSA_REDIS_URL` | backend `REDIS_URL` | runtime required | secret | infrastructure | nonempty Redis URL |
| `MINIO_S3_ENDPOINT` | backend/CMS `MINIO_ENDPOINT` | runtime required | private | infrastructure | credential-free private endpoint |
| `MEDUSA_MINIO_ACCESS_KEY`, `MEDUSA_MINIO_SECRET_KEY` | backend S3 provider | runtime required | secret | infrastructure | nonempty, distinct service credentials |
| `STRAPI_MINIO_ACCESS_KEY`, `STRAPI_MINIO_SECRET_KEY` | CMS S3 provider | runtime required | secret | infrastructure | nonempty, distinct service credentials |
| `MINIO_MEDUSA_BUCKET`, `MINIO_STRAPI_BUCKET` | backend/CMS/Nginx | runtime required | private | infrastructure | fixed valid bucket names |
| `MINIO_PROXY_HOST`, `MINIO_PROXY_SCHEME`, `MINIO_PROXY_PORT` | Nginx media proxy | runtime required | private | infrastructure | private host, scheme, numeric port |
| `MINIO_REGION` | backend/CMS S3 provider | runtime optional | nonsecret | infrastructure | defaults `us-east-1` |
| `APPLICATION_VPS_PUBLIC_IP` | DNS check script | preflight required | nonsecret | infrastructure | IPv4 matching all A records |
| `BACKEND_IMAGE`, `BACKEND_MIGRATION_IMAGE`, `BACKEND_MIGRATION_DEBUG_IMAGE`, `STOREFRONT_IMAGE`, `CMS_IMAGE` | Compose images | runtime required | nonsecret | production | explicit non-`latest` tag; migration and migration-debug images are profile-gated and release `e5dcc3a28b` |
| `NGINX_IMAGE` | Compose image | runtime required | nonsecret | production | pinned non-`latest` tag/digest |
| `APP_PUBLIC_URL`, `NEXT_PUBLIC_BASE_URL` | storefront build/runtime | build + runtime required | public | production; Compose maps first to second | exact `https://pawsland.ir` |
| `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` | storefront build/runtime | build + runtime required | public | production | Medusa publishable key; no private host |
| `MEDUSA_INTERNAL_URL`, `STRAPI_INTERNAL_URL` | storefront server | runtime required | private | Compose literal | `http://backend:9000`, `http://cms:1337` only |
| Browser APIs | storefront browser | build/runtime fixed | public | routing contract | relative `/api/commerce`, `/api/content`, `/api/app`, `/media`; no `NEXT_PUBLIC_*` private host |
| `STRAPI_MEDIA_URL` | storefront media normalizer | runtime required | public | production via `STRAPI_MEDIA_PUBLIC_URL` | canonical `/media/strapi` URL |
| `STORE_CORS`, `ADMIN_CORS`, `AUTH_CORS` | backend HTTP config | runtime required | public | production | exact public origins only |
| `MEDUSA_JWT_SECRET`, `MEDUSA_COOKIE_SECRET`, `OTP_HASH_SECRET` | backend auth/OTP | runtime required | secret | production | nonempty and mutually distinct |
| `SMS_PROVIDER`, `SMS_API_KEY`, `SMS_SENDER` | backend OTP | runtime required; credentials optional when disabled | provider/API secret | production | `disabled` is safe for platform deployment; `dev` is rejected in production |
| `PAYMENT_PROVIDER_MODE` | backend/storefront checkout | build + runtime required | public capability | production | `disabled` is safe for platform deployment; `mock` is rejected in production |
| `BACKEND_PUBLIC_URL` | backend payment callbacks | runtime required | public | production | `https://pawsland.ir/api/commerce` prefix required |
| `STOREFRONT_PAYMENT_RESULT_URL`, `STOREFRONT_PAYMENT_FAILURE_URL` | backend redirects | result required; failure optional | public | production | canonical public checkout URL |
| `MEDUSA_FILE_PUBLIC_URL` | backend S3 file URLs | runtime required | public | infrastructure handoff | canonical `/media/medusa` URL |
| `STRAPI_MEDIA_PUBLIC_URL` | CMS upload/storefront media | runtime required | public | infrastructure handoff | canonical `/media/strapi` URL |
| `PUBLIC_DOMAIN`, `WWW_DOMAIN`, `PANEL_DOMAIN`, `CMS_DOMAIN` | Nginx | runtime required | public | production | pawsland canonical host set |
| `STRAPI_API_TOKEN`, `STRAPI_REVALIDATE_SECRET`, `STRAPI_VIEW_INCREMENT_SECRET` | storefront/CMS | runtime required | secret | production | read-only token and distinct secrets |
| `STRAPI_APP_KEYS`, `STRAPI_API_TOKEN_SALT`, `STRAPI_ADMIN_JWT_SECRET`, `STRAPI_TRANSFER_TOKEN_SALT`, `STRAPI_JWT_SECRET`, `STRAPI_ENCRYPTION_KEY` | CMS | runtime required | secret | production | nonempty and distinct; `APP_KEYS` comma-separated |
| `DATABASE_SSL`, `DATABASE_SSL_REJECT_UNAUTHORIZED` | CMS | runtime optional | nonsecret | Compose/default | booleans only |
| `NGINX_PHASE`, `ACME_WEBROOT`, `SSL_CERTIFICATE_HOST_DIR` | Nginx mounts/template | runtime required | path/nonsecret | production | phase `bootstrap` or `production`; existing host paths |
| `SSL_CERTIFICATE_PATH`, `SSL_CERTIFICATE_KEY_PATH` | Nginx HTTPS template | production phase required | key path sensitive | production | in-container paths only; certificate files are not generated here |

Backend internals are `9000`, storefront internals are `8000`, and CMS internals are `1337`; only Nginx publishes `80` and `443`. The application images build sequentially on this VPS: Backend, CMS, then Storefront.

Platform deployment readiness is separate from live-commerce readiness. With `SMS_PROVIDER=disabled`, OTP login responds with a controlled unavailable error. With `PAYMENT_PROVIDER_MODE=disabled`, online gateway payment and mock Jibimo wallet recharge are unavailable; existing wallet-balance checkout remains independent of the gateway.
