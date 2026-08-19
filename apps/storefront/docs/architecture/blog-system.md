# Blog system

`/blog`, `/blog/category/[categorySlug]`, and `/blog/[articleSlug]` are server routes over the existing Strapi article/category models. Article slugs are global and do not include the category. Route pages own metadata/not-found; `src/views/blog` owns composition; `src/lib/strapi` is the only Strapi wire boundary.

## Contract and rendering

- `STRAPI_INTERNAL_URL` is server-only and absolute; optional `STRAPI_API_TOKEN` must be read-only. Fetch only `status=published`, use explicit relation/component population, and map Strapi 5 payloads once. Never expose author email, raw wire shapes, tokens, or drafts.
- Article blocks and short Site CMS Markdown use `react-markdown` plus `remark-gfm`; raw HTML is skipped, link schemes are validated, and external links receive `noopener noreferrer`. Do not introduce `dangerouslySetInnerHTML` for editorial content.
- Relative and trusted legacy media URLs normalize to `/media/content/*` in `src/lib/strapi/media.ts`; external and signed URLs remain unchanged. Covers are optional.
- Listing metadata does not fetch article blocks. Detail metadata/page calls share React request memoization. ISR is one hour with `strapi:*` tags.

## Publishing and operations

- Public Strapi role: published Article/Category reads plus Home/FAQ/Shipping/Return reads needed by server delivery; no browser FAQ route, author route, or write action. See [CMS permissions](../../cms/docs/auth-permissions/README.md).
- Configure Strapi publish/unpublish webhooks to canonical `POST /api/app/strapi/revalidate` with `x-strapi-revalidate-secret`. Legacy `POST /api/strapi/revalidate` remains a deprecated compatibility alias. Payload may include `slug` and `categorySlug`; the endpoint also invalidates article/category/sitemap tags. Keep `STRAPI_REVALIDATE_SECRET` server-only.
- Preview is deliberately out of scope. Drafts are never fetched by storefront routes and must not be indexed.
- Sitemap includes published blog/category/article URLs and omits SEO `noIndex`. Pagination URLs are canonical to their own `?page=N` URL; malformed page input becomes page one.

## Homepage and views

- Site CMS phase one keeps Home Hero/FAQ and `/shipping`/`/returned` editorial data in the same server-only Strapi boundary. Home is the only FAQ read: its published query explicitly populates and sorts published FAQs; no FAQ route is exposed to the browser. Pages map raw payloads and media before views, fall back to localized local copy on malformed/unavailable CMS data, and never interrupt Medusa category/product commerce reads.
- `strapi:home`, `strapi:faq`, `strapi:shipping`, and `strapi:return` are independent tags. Authenticated webhooks identify a known content type before invalidation; FAQ and Home changes invalidate both Home/FAQ tags and `/`, while policy changes refresh only their route and the sitemap. Unknown types are ignored without broad invalidation.

- Homepage loads eight published card candidates each for newest (`publishedAt`, then `createdAt` descending) and popular (`viewCount`, then `publishedAt` descending). The server hydrates its 10-minute React Query entry; `HomepageBlogSection` consumes that entry and refreshes through the internal published-only route. It renders up to five cards, newest-first, with a 3/2 newest/popular quota.
- `mergeHomepageArticles` uses mapped `Article.id` (Strapi `documentId`, numeric-id fallback) rather than title, preserves source order, then backfills remaining newest and popular candidates. Empty or failed CMS requests omit only this section. Homepage ranking fetches revalidate every 10 minutes; editorial webhooks also invalidate `/`, while view writes wait for that interval.
- A detail-page client leaf calls the controlled, shared-secret view endpoint once per browser session (`blog:viewed:<articleId>`) through its feature service and React Query mutation. It is approximate page views, not unique-visitor analytics; listing, metadata, sitemap, and SSR never increment it.
- `navigation.blog` is a standalone desktop/mobile primary link. It is active only for `/blog` and `/blog/*`, never part of the category mega menu. Homepage labels are `home.blog.{title,description,viewAll}`.

## Listing presentation

- Route pages keep server Strapi reads for metadata/not-found, seed exact React Query keys, and hydrate the matching listing/category/article query. Browser queries call only mapped, published-only same-origin `/api/app/blog` routes; legacy `/api/blog` routes remain compatible. They validate mapped payloads, retain cached data on later refetch failure, and never access Strapi directly.
- `src/views/blog` composes the hydrated `/blog` and category-listing data into a compact editorial header, existing breadcrumb (category only), article grid, and existing URL pagination. It must not reorder, filter, or map listing data.
- Main-listing categories are crawlable links styled as horizontally scrollable chips on phones and wrapping chips from `small` (1024px). The category route intentionally has no global chip strip because it receives no category collection.
- Listing cards use the `ArticleCard` `listing` variant only; homepage uses the default card presentation and article detail uses the `related` variant. The grid is one column below `xsmall` (512px), two columns at `xsmall`, and three at `small`.
- Route loading mirrors its route’s header/card geometry and pagination footprint. Empty and error states retain their existing conditions and recovery behavior; category empty state may link back to `/blog`.

## Article presentation

- Article routes keep the server-rendered `BlogArticle` composition: the existing breadcrumb/JSON-LD/view tracker and mapped article/related props remain intact. Header and optional cover use the `narrow` container; the reading column is `max-w-3xl` (768px). The cover uses a 16:10 phone / 16:8 desktop surface with `object-contain` so editorial media is never cropped.
- `ArticleBody`/`Markdown` own long-form styling only. Preserve safe Markdown handling, semantic headings, responsive media/captions, RTL lists/quotes, and local `overflow-x-auto` for tables and LTR code blocks; never add a second content parse for decorative UI.
- Optional cover, author, date, and related content are omitted cleanly. Related cards use the detail-only `related` variant in a one/two/three-column grid (phone/512px/1024px); its focus ring is inset and hover media honors reduced motion. Table of contents and sharing are absent unless a later feature can derive them without new data/client-wide hydration.
- Detail loading mirrors header, cover, and reading geometry. Use existing focus styles, semantic article/time/link markup, meaningful media alt text, and logical RTL alignment at phone through desktop widths.

## Validation

Verify public role permissions, webhook secret rejection, CMS outage/error boundary, draft exclusion, invalid slugs, RTL mobile/desktop, missing media, external Markdown links, metadata/JSON-LD/sitemap, and page links. Run storefront lint/build and `git diff --check`; no storefront test runner exists.
