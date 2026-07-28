# Blog system

`/blog`, `/blog/category/[categorySlug]`, and `/blog/[articleSlug]` are server routes over the existing Strapi article/category models. Article slugs are global and do not include the category. Route pages own metadata/not-found; `src/views/blog` owns composition; `src/lib/strapi` is the only Strapi wire boundary.

## Contract and rendering

- `STRAPI_API_URL` is server-only; optional `STRAPI_API_TOKEN` must be read-only. Fetch only `status=published`, use explicit relation/component population, and map Strapi 5 payloads once. Never expose author email, raw wire shapes, tokens, or drafts.
- Article blocks are Strapi Markdown/media/quote/slider components. `react-markdown` plus `remark-gfm` renders CommonMark/GFM; raw HTML is skipped, link schemes are validated, and external links receive `noopener noreferrer`. Do not introduce `dangerouslySetInnerHTML` for editorial content.
- Relative and absolute media URLs normalize in `src/lib/strapi/media.ts`; `next.config.js` permits the configured Strapi host. Covers are optional.
- Listing metadata does not fetch article blocks. Detail metadata/page calls share React request memoization. ISR is one hour with `strapi:*` tags.

## Publishing and operations

- Public Strapi role: published `find`/`findOne` for article/category only; no author route or write action. See [CMS permissions](../../cms/docs/auth-permissions/README.md).
- Configure Strapi publish/unpublish webhooks to `POST /api/strapi/revalidate` with `x-strapi-revalidate-secret`. Payload may include `slug` and `categorySlug`; the endpoint also invalidates article/category/sitemap tags. Keep `STRAPI_REVALIDATE_SECRET` server-only.
- Preview is deliberately out of scope. Drafts are never fetched by storefront routes and must not be indexed.
- Sitemap includes published blog/category/article URLs and omits SEO `noIndex`. Pagination URLs are canonical to their own `?page=N` URL; malformed page input becomes page one.

## Homepage and views

- Homepage loads eight published card candidates each for newest (`publishedAt`, then `createdAt` descending) and popular (`viewCount`, then `publishedAt` descending). The server hydrates its 10-minute React Query entry; `HomepageBlogSection` consumes that entry and refreshes through the internal published-only route. It renders up to five cards, newest-first, with a 3/2 newest/popular quota.
- `mergeHomepageArticles` uses mapped `Article.id` (Strapi `documentId`, numeric-id fallback) rather than title, preserves source order, then backfills remaining newest and popular candidates. Empty or failed CMS requests omit only this section. Homepage ranking fetches revalidate every 10 minutes; editorial webhooks also invalidate `/`, while view writes wait for that interval.
- A detail-page client leaf calls the controlled, shared-secret view endpoint once per browser session (`blog:viewed:<articleId>`) through its feature service and React Query mutation. It is approximate page views, not unique-visitor analytics; listing, metadata, sitemap, and SSR never increment it.
- `navigation.blog` is a standalone desktop/mobile primary link. It is active only for `/blog` and `/blog/*`, never part of the category mega menu. Homepage labels are `home.blog.{title,description,viewAll}`.

## Listing presentation

- Route pages keep server Strapi reads for metadata/not-found, seed exact React Query keys, and hydrate the matching listing/category/article query. Browser queries call only published-only same-origin `/api/blog` routes, validate mapped payloads, and retain cached data on later refetch failure; they never access Strapi directly.
- `src/views/blog` composes the hydrated `/blog` and category-listing data into a compact editorial header, existing breadcrumb (category only), article grid, and existing URL pagination. It must not reorder, filter, or map listing data.
- Main-listing categories are crawlable links styled as horizontally scrollable chips on phones and wrapping chips from `small` (1024px). The category route intentionally has no global chip strip because it receives no category collection.
- Listing cards use the `ArticleCard` `listing` variant only; the default card presentation remains for homepage and related-article consumers. The grid is one column below `xsmall` (512px), two columns at `xsmall`, and three at `small`.
- Route loading mirrors its route’s header/card geometry and pagination footprint. Empty and error states retain their existing conditions and recovery behavior; category empty state may link back to `/blog`.

## Validation

Verify public role permissions, webhook secret rejection, CMS outage/error boundary, draft exclusion, invalid slugs, RTL mobile/desktop, missing media, external Markdown links, metadata/JSON-LD/sitemap, and page links. Run storefront lint/build and `git diff --check`; no storefront test runner exists.
