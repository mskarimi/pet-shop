# CMS Architecture

## Scope

- Strapi `5.46.1` content service in `apps/cms`; not a Medusa commerce service or Next.js UI.
- Owns editorial content, global settings, uploaded assets, admin access, and its REST API.
- The storefront consumes published blog content through its server-only Strapi boundary; the cross-app contract is documented in the [API guide](../api/README.md).

## Layout

| Path | Responsibility |
| --- | --- |
| `src/api` | Five content types; Article adds one controlled atomic view-increment route/service while other behavior uses core APIs. |
| `src/components/shared` | Reusable dynamic-zone and SEO components. |
| `config` | Server, admin secrets, REST limits, database, middleware, plugin configuration. |
| `scripts/seed.js`, `data/` | Example content/media importer. |
| `src/index.ts` | Empty register hook plus the production Public-role blog-permission bootstrap. |

## Boundaries

- `src/extensions` has no implementation; no custom admin/plugin extension is active.
- `config/plugins.ts` is empty. Cloud and Users & Permissions are installed; the latter supports the production bootstrap that reconciles only anonymous Article/Category reads. See [auth and permissions](../auth-permissions/README.md).
- Default middleware stack is Strapi standard. No custom middleware or policies exists; the Article route is intentionally public but bodyless and published-only.
- REST defaults: limit `25`, maximum `100`, count enabled. See [API](../api/README.md).

## Configuration

- `server.ts`: `HOST`, `PORT`, `APP_KEYS`.
- `admin.ts`: admin/API/transfer/encryption secrets; never document values.
- `database.ts`: SQLite default; PostgreSQL/MySQL selectable by `DATABASE_CLIENT`.
- `.env.example` is the public variable template. See [operations](../operations/README.md) and [database](../database/README.md).
