# CMS API

Application types use Strapi core routers/controllers/services. Article adds one controlled custom write route; no generated OpenAPI document exists.

## REST contract

- Core REST resources: `/api/articles`, `/api/authors`, `/api/categories`, `/api/global`, `/api/about`, `/api/home-page`, `/api/shipping-page`, `/api/return-page`, `/api/faqs`.
- REST config: default limit `25`, maximum `100`, `withCount: true` (`config/api.ts`).
- Relations, media, and dynamic-zone components require Strapi query population; callers must request and handle only the fields they need.
- `article` draft/publish state affects its public result. Category and author are non-draft editorial reference types.
- Public blog consumers use only published `/api/articles` and `/api/categories`. Request explicit `fields` and `populate` selections for card/detail shapes; do not use `populate=*`. Article detail blocks are the only response that needs dynamic-zone population.
- Do not expose `/api/authors` publicly: article consumers may populate only `author.name` and `author.avatar`; `author.email` is private regardless.
- `shared.rich-text.body` is Markdown. It is a typed dynamic-zone value, not an HTML contract.
- Exact generated response shape, filters, population syntax, status behavior, and auth are Strapi-version dependent; verify against the running CMS and schemas before changing a consumer.

## Site CMS public reads

- Storefront uses published-only `home-page`, `shipping-page`, and `return-page` reads with explicit fields/population. Home explicitly populates and sorts its published `faqs` relation; it is the only storefront FAQ read path.
- Populate only `faqSection`, `faqs`, `sections`, `notes`, `related`, and `seo` as needed. Never use `populate=*`; validate JSON arrays and media before rendering.
- `faq` has no standalone storefront endpoint or consumer. Its Public `find` action exists only to authorize the published Home relation; `faq.findOne` and all public writes remain disabled.

## Article view increment

`POST /api/articles/:documentId/view` accepts no update body and returns `204`. It requires the server-only `x-strapi-view-increment-secret`, then atomically increments `view_count` only where the Strapi 5 document ID exists and `published_at` is non-null; unknown and draft records return not-found-equivalent responses. It returns no article data and is not a general Article update API.

## Compatibility

- Treat plural paths, UIDs, relation names, component names, and published-content behavior as external contracts.
- Add a canonical endpoint record here only when custom behavior or a real consumer makes source/schema insufficient. Do not copy generated API documentation.
- Document cross-project consumption in `architecture/integrations.md` only after it exists; link to the consumer's canonical docs.
