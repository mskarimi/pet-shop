# CMS API

All application types use Strapi core routers/controllers/services; no custom routes, controllers, services, policies, or generated OpenAPI document exists.

## REST contract

- Core REST resources: `/api/articles`, `/api/authors`, `/api/categories`, `/api/global`, `/api/about`.
- REST config: default limit `25`, maximum `100`, `withCount: true` (`config/api.ts`).
- Relations, media, and dynamic-zone components require Strapi query population; callers must request and handle only the fields they need.
- `article` draft/publish state affects its public result. Category and author are non-draft editorial reference types.
- Public blog consumers use only published `/api/articles` and `/api/categories`. Request explicit `fields` and `populate` selections for card/detail shapes; do not use `populate=*`. Article detail blocks are the only response that needs dynamic-zone population.
- Do not expose `/api/authors` publicly: article consumers may populate only `author.name` and `author.avatar`; `author.email` is private regardless.
- `shared.rich-text.body` is Markdown. It is a typed dynamic-zone value, not an HTML contract.
- Exact generated response shape, filters, population syntax, status behavior, and auth are Strapi-version dependent; verify against the running CMS and schemas before changing a consumer.

## Compatibility

- Treat plural paths, UIDs, relation names, component names, and published-content behavior as external contracts.
- Add a canonical endpoint record here only when custom behavior or a real consumer makes source/schema insufficient. Do not copy generated API documentation.
- Document cross-project consumption in `architecture/integrations.md` only after it exists; link to the consumer's canonical docs.
