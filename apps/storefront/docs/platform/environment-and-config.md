# Environment and configuration

The committed template is `.env.template`; `.env.local` exists locally and is ignored. Never document or commit its values.

| Variable | Exposure/use |
| --- | --- |
| `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` | Public Medusa publishable key; required. |
| `NEXT_PUBLIC_BASE_URL` | Public absolute storefront URL through `getBaseURL`. |
| `NEXT_PUBLIC_LEGACY_COMMERCE_MEDIA_ORIGINS`, `NEXT_PUBLIC_LEGACY_COMMERCE_MEDIA_BUCKET` | Public, temporary compatibility inputs for persisted legacy object URLs; remove after they age out. |
| `NEXT_PUBLIC_STRIPE_KEY` | Public optional Stripe key; verify feature use before relying on it. |
| `MEDUSA_INTERNAL_URL`, `STRAPI_INTERNAL_URL` | Required server-only credential-free service origins. |
| `MINIO_PUBLIC_INTERNAL_URL`, `MINIO_MEDUSA_BUCKET`, `MINIO_STRAPI_BUCKET` | Development-only fixed media rewrite destination and buckets; server-only. |
| `MEDUSA_CLOUD_S3_HOSTNAME`, `MEDUSA_CLOUD_S3_PATHNAME` | Server/build config for allowed remote image patterns. |
| `NODE_ENV` | Framework/runtime mode. |
| `STRAPI_MEDIA_URL`, `STRAPI_LEGACY_MEDIA_ORIGINS` | Server-only current base and temporary exact public origins for content-media normalization. |
| `STRAPI_API_TOKEN` | Optional server-only read-only Strapi token; never public. |
| `STRAPI_REVALIDATE_SECRET` | Server-only webhook shared secret. |

Public variables are bundled and are never secrets. Internal URL resolution rejects missing, relative, credentialed, path-bearing, query-bearing, or non-HTTP(S) values. `NEXT_PUBLIC_MEDUSA_BACKEND_URL` and `STRAPI_API_URL` are deprecated and unused.

Configuration: `tsconfig.json` enables strict mode and source aliases. `next.config.js` enables development-only fixed service/media rewrites, strict React, fetch logging, unoptimized images, required external remote patterns, and ignored TypeScript build errors. Production routing belongs to the actual edge; see [service routing](service-routing.md).

Exact storefront scripts are `dev`, `build`, `start`, `lint`, `analyze`, and `fetch-openapi` in `package.json`. There are no test, typecheck, format, or code-generation scripts beyond OpenAPI fetching. `openapidoc.json`, Next build output, Turbo output, dependencies, coverage, env files, and `tsconfig.tsbuildinfo` follow the checked-in/ignored state in `.gitignore`; do not hand-edit generated build output.
