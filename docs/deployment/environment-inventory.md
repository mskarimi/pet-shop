# Production environment inventory

`scripts/deploy/application.sh` generates the protected remote runtime file from immutable local inputs. Never put values in this document or examples.

| Variable name | Consumed by | Required / phase | Public / secret | Source | Validation |
| --- | --- | --- | --- | --- | --- |
| `MEDUSA_DATABASE_URL` | backend `DATABASE_URL` | runtime required | secret | infrastructure | nonempty DB URL |
| `STRAPI_DATABASE_URL` | CMS `DATABASE_URL` | runtime required | secret | infrastructure | nonempty DB URL |
| `REDIS_PASSWORD` | Infrastructure Redis only | deployment required | secret | operator | stable value, at least 32 characters; never copied to Application runtime |
| `REDIS_URL` | Medusa `projectConfig`, Event/Workflow modules | runtime required | secret | derived | `redis://` private Infrastructure endpoint derived from `REDIS_PASSWORD`; never printed |
| `MINIO_S3_ENDPOINT` | backend/CMS `MINIO_ENDPOINT` | runtime required | private | derived | `http://INFRASTRUCTURE_VPS_PRIVATE_IP:9000` |
| `MEDUSA_MINIO_ACCESS_KEY`, `MEDUSA_MINIO_SECRET_KEY` | backend S3 provider | runtime required | secret | Infrastructure handoff | mapped from scoped `MINIO_MEDUSA_*` |
| `STRAPI_MINIO_ACCESS_KEY`, `STRAPI_MINIO_SECRET_KEY` | CMS S3 provider | runtime required | secret | Infrastructure handoff | mapped from scoped `MINIO_STRAPI_*` |
| `MINIO_MEDUSA_BUCKET`, `MINIO_STRAPI_BUCKET` | backend/CMS/Nginx | runtime required | private | infrastructure | fixed valid bucket names |
| `MINIO_PROXY_HOST`, `MINIO_PROXY_SCHEME`, `MINIO_PROXY_PORT` | Nginx media proxy | runtime required | private | derived | Infrastructure private IP, `http`, `9000` |
| `MINIO_REGION` | backend/CMS S3 provider | runtime optional | nonsecret | infrastructure | defaults `us-east-1` |
| `APPLICATION_VPS_PUBLIC_IP` | DNS check script | preflight required | nonsecret | infrastructure | IPv4 matching all A records |
| `APPLICATION_VPS_PRIVATE_IP`, `INFRASTRUCTURE_VPS_PRIVATE_IP` | protected runtime preflight topology proof | runtime required | private/nonsecret | infrastructure | exact Application address assignment; Infrastructure value must be RFC1918 IPv4 and exactly match PostgreSQL `:5432`, Redis `:6379`, and every configured MinIO endpoint `:9000` |
| `DEPLOYMENT_GIT_REF` / `DEPLOYMENT_GIT_COMMIT` / `DEPLOYMENT_GIT_BRANCH` | read-only preflight source proof | deployment control | nonsecret | operator | resolved locally to a full immutable commit; remote existing checkout must contain and have `HEAD` exactly at that commit without Git mutation |
| `IMAGE_TAG` | deployment source marker | runtime required | nonsecret | deployer | checked-out Git commit tag |
| `BACKEND_IMAGE_TAG`, `BACKEND_MIGRATION_IMAGE_TAG`, `CMS_IMAGE_TAG`, `STOREFRONT_IMAGE_TAG` | source-built Compose images | protected runtime | nonsecret | deployer | per-service tags; a scoped target changes only its owned family |
| `NGINX_IMAGE` | Nginx | runtime required | nonsecret | Compose default | pinned `nginx:1.27.5-alpine` unless overridden |
| `APP_PUBLIC_URL`, `NEXT_PUBLIC_BASE_URL` | storefront build/runtime | build + runtime required | public | derived | `https://$MAIN_DOMAIN` |
| `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` | storefront build/runtime | build + runtime required | public | Medusa bootstrap | one deployment-managed publishable key linked to the Store default Sales Channel |
| `MEDUSA_INTERNAL_URL`, `STRAPI_INTERNAL_URL` | storefront server | runtime required | private | Compose literal | `http://backend:9000`, `http://cms:1337` only |
| Browser APIs | storefront browser | build/runtime fixed | public | routing contract | relative `/api/commerce`, `/api/content`, `/api/app`, `/media`; no `NEXT_PUBLIC_*` private host |
| `STRAPI_MEDIA_URL` | storefront media normalizer | runtime required | public | production via `STRAPI_MEDIA_PUBLIC_URL` | canonical `/media/strapi` URL |
| `STORE_CORS`, `ADMIN_CORS`, `AUTH_CORS` | backend HTTP config | runtime required | public | derived | canonical storefront, `www`, and panel origins |
| `MEDUSA_JWT_SECRET`, `MEDUSA_COOKIE_SECRET`, `OTP_HASH_SECRET` | backend auth/OTP | runtime required | secret | production | nonempty and mutually distinct |
| `SMS_PROVIDER` | backend OTP | runtime required | capability | production | must be `kavenegar`; console/dev and disabled modes are non-production only |
| `KAVENEGAR_API_KEY`, `KAVENEGAR_OTP_TEMPLATE`, `KAVENEGAR_REQUEST_TIMEOUT_MS` | backend OTP | required only when `SMS_PROVIDER=kavenegar` | API key secret; remaining values nonsecret | operator | API key is Backend runtime-only; template is `pawslandotp`; timeout defaults to `5000` ms; never print or expose the API key |
| `PAYMENT_PROVIDER_MODE` | backend/storefront checkout | build + runtime required | public capability | production | `disabled` is safe for platform deployment; `mock` is rejected in production |
| `BACKEND_PUBLIC_URL` | backend payment callbacks | runtime required | public | derived | storefront `/api/commerce` |
| `SEP_PROVIDER_MODE`, `SEP_LIVE_ADMISSION`, `SEP_ADMISSION_PAUSED` | backend SEP | runtime | server-only | protected runtime generator and Compose | Defaults `disabled`, `false`, `false` |
| `JIBIMO_API_KEY`, `SEP_TERMINAL_CODE`, `SEP_EVIDENCE_OPERATOR_IDS` | backend SEP | key and terminal required in real mode | protected | runtime generator and backend Compose environment | operator IDs are optional |
| `STOREFRONT_PUBLIC_ORIGIN` | backend live SEP URLs | required for real SEP | public | derived from `APP_PUBLIC_URL` in Compose | [Online payment configuration](../flows/online-payment.md) |
| `STOREFRONT_PAYMENT_RESULT_URL`, `STOREFRONT_PAYMENT_FAILURE_URL` | backend redirects | result required; failure optional | public | production | canonical public checkout URL |
| `MEDUSA_FILE_PUBLIC_URL` | backend S3 file URLs | runtime required | public | derived | storefront `/media/medusa` |
| `STRAPI_MEDIA_PUBLIC_URL` | CMS upload/storefront media | runtime required | public | derived | storefront `/media/strapi` |
| `PUBLIC_DOMAIN`, `WWW_DOMAIN`, `PANEL_DOMAIN`, `CMS_DOMAIN` | Nginx | runtime required | public | derived | panel/CMS URLs in Infrastructure handoff establish the host set |
| `STRAPI_API_TOKEN` | storefront | runtime optional | secret | operator | omitted by default; published Article/Category reads use Strapi public permissions |
| `STRAPI_REVALIDATE_SECRET`, `STRAPI_VIEW_INCREMENT_SECRET` | storefront/CMS | runtime required | secret | operator | distinct stable webhook/application secrets |
| `STRAPI_APP_KEYS`, `STRAPI_API_TOKEN_SALT`, `STRAPI_ADMIN_JWT_SECRET`, `STRAPI_TRANSFER_TOKEN_SALT`, `STRAPI_JWT_SECRET`, `STRAPI_ENCRYPTION_KEY` | CMS | runtime required | secret | production | nonempty and distinct; `APP_KEYS` comma-separated |
| `DATABASE_SSL`, `DATABASE_SSL_REJECT_UNAUTHORIZED` | CMS | runtime optional | nonsecret | Compose/default | booleans only |
| `NGINX_PHASE`, `ACME_WEBROOT`, `SSL_CERTIFICATE_HOST_DIR` | Nginx mounts/template | runtime required | path/nonsecret | deployer | bootstrap paths; phase follows certificate existence |
| `SSL_CERTIFICATE_PATH`, `SSL_CERTIFICATE_KEY_PATH` | Nginx HTTPS template | production phase required | key path sensitive | derived | `/etc/letsencrypt/live/$PUBLIC_DOMAIN` |

Backend internals are `9000`, storefront internals are `8000`, and CMS internals are `1337`; only Nginx publishes `80` and `443`. Redis is Infrastructure-only; no Application VPS Redis service, listener, volume, or raw password is permitted. The application images build sequentially on this VPS: Backend, CMS, then Storefront.

Production runtime validation requires `SMS_PROVIDER=kavenegar`, its protected backend-only API key, and the `pawslandotp` template; local/test console and disabled modes are not deployable. With `PAYMENT_PROVIDER_MODE=disabled`, legacy Jibimo checkout and mock wallet recharge are unavailable. SEP admission uses its own settings. See [online payment modes](../flows/online-payment.md).

For local OTP validation, use `SMS_PROVIDER=dev`; an ignored local backend environment may enable the existing fixed-code debugging controls. A deliberate Kavenegar check requires the protected backend runtime key plus `SMS_PROVIDER=kavenegar` and `KAVENEGAR_OTP_TEMPLATE=pawslandotp`; request one code, confirm only masked delivery metadata in backend logs, then remove the credential from the local/runtime input. Never place the key in source, Storefront variables, or deployment output.
