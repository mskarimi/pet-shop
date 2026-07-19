# CMS Architecture

## Scope

- Strapi `5.46.1` content service in `apps/cms`; not a Medusa commerce service or Next.js UI.
- Owns editorial content, global settings, uploaded assets, admin access, and its REST API.
- No verified backend/storefront CMS consumer or synchronization exists. Do not create an integration contract until a caller exists; then document it here without copying the consumer's docs.

## Layout

| Path | Responsibility |
| --- | --- |
| `src/api` | Five content types; all use Strapi core routes/controllers/services. |
| `src/components/shared` | Reusable dynamic-zone and SEO components. |
| `config` | Server, admin secrets, REST limits, database, middleware, plugin configuration. |
| `scripts/seed.js`, `data/` | Example content/media importer. |
| `src/index.ts` | Empty register/bootstrap hooks; add runtime behavior deliberately. |

## Boundaries

- `src/extensions` has no implementation; no custom admin/plugin extension is active.
- `config/plugins.ts` is empty. Cloud and Users & Permissions are installed; only Users & Permissions behavior is used by the seed.
- Default middleware stack is Strapi standard. No project custom middleware or policies exists.
- REST defaults: limit `25`, maximum `100`, count enabled. See [API](../api/README.md).

## Configuration

- `server.ts`: `HOST`, `PORT`, `APP_KEYS`.
- `admin.ts`: admin/API/transfer/encryption secrets; never document values.
- `database.ts`: SQLite default; PostgreSQL/MySQL selectable by `DATABASE_CLIENT`.
- `.env.example` is the public variable template. See [operations](../operations/README.md) and [database](../database/README.md).
