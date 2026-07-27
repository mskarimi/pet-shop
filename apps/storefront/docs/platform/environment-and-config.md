# Environment and configuration

The committed template is `.env.template`; `.env.local` exists locally and is ignored. Never document or commit its values.

| Variable | Exposure/use |
| --- | --- |
| `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` | Public; the only variable enforced by `check-env-variables.js` at Next config load. |
| `NEXT_PUBLIC_MEDUSA_BACKEND_URL` | Public API/SDK base URL. |
| `NEXT_PUBLIC_BASE_URL` | Public absolute storefront URL through `getBaseURL`. |
| `NEXT_PUBLIC_STRIPE_KEY` | Public optional Stripe key; verify feature use before relying on it. |
| `MEDUSA_CLOUD_S3_HOSTNAME`, `MEDUSA_CLOUD_S3_PATHNAME` | Server/build config for allowed remote image patterns. |
| `NODE_ENV` | Framework/runtime mode. |
| `STRAPI_API_URL` | Server-only Strapi REST/media base for blog delivery. |
| `STRAPI_MEDIA_URL` | Optional server-only public media base for relative legacy URLs/MinIO. |
| `STRAPI_API_TOKEN` | Optional server-only read-only Strapi token; never public. |
| `STRAPI_REVALIDATE_SECRET` | Server-only webhook shared secret. |

Public variables are bundled and are never secrets. `Needs verification`: runtime validation of backend/base URLs; only the publishable key is checked.

Configuration: `tsconfig.json` enables strict mode, `baseUrl: ./src`, and `@lib`, `@modules`, `@pages`, `@components`, `@views`, `@queries`, `@styles` aliases (`@pages` points to a directory that does not exist). `next.config.js` enables strict React, fetch logging, unoptimized images, remote patterns, and ignored TypeScript build errors. Tailwind 3 uses the Medusa UI preset and custom IRANSans/colors/radii/screens/animations. PostCSS loads Tailwind/autoprefixer. ESLint 9 uses Next core-web-vitals/typescript with two React hook rules disabled.

Exact storefront scripts are `dev`, `build`, `start`, `lint`, `analyze`, and `fetch-openapi` in `package.json`. There are no test, typecheck, format, or code-generation scripts beyond OpenAPI fetching. `openapidoc.json`, Next build output, Turbo output, dependencies, coverage, env files, and `tsconfig.tsbuildinfo` follow the checked-in/ignored state in `.gitignore`; do not hand-edit generated build output.
