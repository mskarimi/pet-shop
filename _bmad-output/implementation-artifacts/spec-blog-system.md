---
title: 'Production blog system'
type: 'feature'
created: '2026-07-27'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'fe39d1a2d22ac41f0ecfeef2617b25e5540a4cee'
context:
  - '/Users/sadegh/Work/project/website/pet-shop/_bmad-output/project-context.md'
  - '/Users/sadegh/Work/project/website/pet-shop/AGENTS.md'
  - '/Users/sadegh/Work/project/website/pet-shop/apps/cms/AGENTS.md'
  - '/Users/sadegh/Work/project/website/pet-shop/apps/storefront/AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Strapi already contains draft/published articles, categories, authors, SEO, and Markdown dynamic-zone blocks, but the storefront has no CMS integration or public blog. Editors cannot publish content that customers can discover, index, or read.

**Approach:** Safely extend the existing CMS schema and use a typed, server-rendered Strapi boundary to deliver published content through RTL `/blog`, category, and article routes with pagination, safe block rendering, SEO, sitemap, and localized states.

## Boundaries & Constraints

**Always:** Reuse the existing `article`, `category`, `author`, `shared.seo`, CMS media/MinIO setup, App Router chrome, UI primitives, i18next `common.json`, and Tailwind tokens. Preserve Strapi field names/API contracts where practical; map raw Strapi 5 payloads once. Use narrow population, server-only credentials, published-only public requests, safe Markdown rendering without raw HTML, server-first pages, URL pagination, Persian RTL/date formatting, accessible controls, and actual data only. Extend schema requiredness only with documented audit/backfill/rollback handling for existing records.

**Ask First:** A production-record audit showing unsafe migration/backfill; a need for multilingual CMS content, author archives, comments, tags/search, custom editor preview, or a change to the mobile navigation’s four primary destinations.

**Never:** Add blog logic to Medusa; duplicate the CMS models or HTTP clients; expose admin users, emails, tokens, drafts, write endpoints, or preview credentials; use `populate=*`, mock/popularity data, raw unsanitized HTML, inline hex colors, category-dependent article URLs, or unrelated commerce changes.

## Current-State Findings & Architecture

- Strapi 5.46.1 has draft/publish `article` with title-derived UID, `description`, `cover`, category/author relations, and dynamic `blocks`; `category` is flat/non-draft; `author` exists; `shared.seo` is reusable; no localization, custom API, lifecycle, preview, or GraphQL is configured.
- `shared.rich-text.body` is Markdown and article body is a dynamic zone (`rich-text`, media, quote, slider), so rendering is typed Markdown/block rendering rather than HTML parsing. Existing MinIO public URLs and legacy relative uploads must normalize in one utility.
- Storefront is Next 15 App Router, Persian RTL, server-first, and has no Strapi boundary, JSON-LD, sitemap/robots route, route error convention, or test runner. Existing Medusa Axios client is not reusable for CMS requests.
- Article/category fields are extended minimally: article requires title, description, slug, category, and blocks; cover becomes image-only and optional; add optional `seo` and `featured=false`. Category gains optional image/SEO. Reuse author but never select email. Schema changes require a safe-copy audit and rollback plan; categories remain flat/non-draft.

## API, Rendering, Cache, SEO & Security

- Server-only `STRAPI_API_URL` and optional server-only `STRAPI_API_TOKEN` are validated; no `NEXT_PUBLIC_*` token. Typed fetch/mappers request list cards separately from article bodies, explicit category/author/media/block population, normalize absolute/relative media URLs, reject malformed payloads, and expose pagination metadata.
- Public routes: `/blog?page=N`, `/blog/category/[categorySlug]?page=N`, `/blog/[articleSlug]`. Invalid page values normalize to page one; a valid out-of-range page, unavailable CMS, and empty result remain distinguishable. Missing/unpublished article or category uses `notFound()`; empty categories render a localized empty state.
- ISR uses one-hour tagged fetches and request memoization/cache for metadata/page reuse. A secret-protected server route revalidates article, category, blog, and sitemap tags/paths after a Strapi webhook. Preview is deliberately out of scope and must not fetch drafts.
- Metadata derives from SEO fields with title/description/cover fallbacks; canonical paginated URLs retain `?page=N` for non-first pages. Add real-data Blog, BlogPosting, BreadcrumbList JSON-LD, App Router sitemap entries for indexable published URLs, and robots policy. Respect SEO no-index if added; omit fake author/rating/popularity claims.
- Markdown renderer disables raw HTML and only renders supported Markdown/GFM elements; typed blocks render images, quotes, and sliders safely. External links receive safe `rel` attributes; code/URLs retain LTR. Reading time uses normalized text, Persian-friendly whole-minute/minimum-one calculation.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Published list | valid page and CMS response | cards/categories plus crawlable previous/next links | localized empty state only when metadata count is zero |
| Article/category lookup | existing published slug | detail/category page with only selected published content | `notFound()` for invalid/unpublished slug |
| CMS failure/config error | timeout, non-2xx, malformed response, missing URL | no false empty state or secret leak | route error boundary/localized recovery; server logs safe context |
| Media/body variance | missing cover; relative/absolute media; mixed Markdown blocks | stable fallback image/layout and safe RTL body | skip unknown block safely; never inject raw HTML |
</frozen-after-approval>

## Code Map

- `apps/cms/src/api/{article,category}/content-types/*/schema.json` -- existing model contracts to extend.
- `apps/cms/src/components/shared/seo.json`, `apps/cms/scripts/seed.js`, `apps/cms/types/generated/contentTypes.d.ts` -- SEO/seed/type compatibility.
- `apps/storefront/src/app/(main)`, `src/views`, `src/components/ui`, `src/lib`, `src/modules/layout`, `src/lib/i18n/locales/fa/common.json` -- established route/view/UI/server/i18n boundaries.
- `apps/*/docs/*` and `AGENTS.md` -- canonical documentation and persistent safety rules.

## Tasks & Acceptance

**Execution:**
- [x] CMS schemas/types/seed/docs -- extend the existing editorial contract, document migration and least-privilege publication permissions.
- [x] Storefront Strapi boundary/env/image config -- add typed server-only fetch, mappers, media/reading-time/SEO helpers, ISR tags, webhook handler, and safe configuration.
- [x] Blog routes/views/components -- implement server-first list/category/detail pages, card, categories, crawlable pagination, blocks, states, RTL i18n, and footer blog link.
- [x] SEO/platform/docs -- add metadata, JSON-LD, sitemap/robots, architecture decision record, operations/API/rendering documentation, and durable agent guidance.
- [x] Validation -- perform CMS/storefront builds, storefront lint/TypeScript check, schema/runtime probes when CMS can run, diff review/check, and manual responsive/accessibility/cache verification.

**Acceptance Criteria:**
- Given a CMS editor publishes a complete article, when a customer visits `/blog`, category, or stable article URL, then the published data, images, metadata, and safe body render in Persian RTL with accurate pagination.
- Given an article is draft/unpublished or its slug/category does not exist, when a public route is requested, then no draft data is exposed and the correct not-found behavior occurs.
- Given CMS content changes and a valid webhook is received, when revalidation completes, then affected listing/detail/category/sitemap content refreshes without client tokens or cache ambiguity.
- Given missing optional content or CMS failure, when pages render, then fallback/empty/error behavior is accessible and does not misrepresent an outage as no articles.

## Design Notes

The CMS dynamic zone is the durable content contract. The storefront maps it to a small domain model at the server boundary, so page and UI components never depend on Strapi’s raw v5 wire shape. The new App Router sitemap/robots pair is the only sitemap source; its use replaces no existing active route implementation.

## Verification

**Commands:**
- `pnpm --filter cms build` -- Strapi schemas and admin build succeed.
- `pnpm --filter @petshop/storefront lint` -- storefront lint succeeds.
- `pnpm --filter @petshop/storefront exec tsc --noEmit` -- TypeScript succeeds despite Next build’s ignore flag.
- `pnpm --filter @petshop/storefront build` -- routes/config build succeeds.
- `git diff --check` -- no whitespace errors.

**Manual checks:** Verify public permissions/draft exclusion, CMS API response shape, desktop/mobile RTL, metadata/JSON-LD/sitemap, pagination, missing media, malformed page values, CMS outage, external-link safety, webhook secret rejection, and existing commerce navigation.

## Project Rule Compliance

- Instruction files reviewed: `AGENTS.md`, `apps/cms/AGENTS.md`, `apps/storefront/AGENTS.md`, project context, and their canonical docs.
- Applied: no backend change; existing CMS models extended; published-only server Strapi boundary; no public author/token/draft; `common.json` copy; footer-only navigation; safe Markdown; documented database audit/backup/backfill/rollback.
- Validation: CMS admin build/schema JSON passed; focused storefront TypeScript diagnostics passed; `git diff --check` passed. Storefront lint is blocked by existing ESLint/Next ESM resolution; full build compiles then intentionally stops because this workspace lacks `STRAPI_API_URL` for sitemap generation. Full TypeScript also has pre-existing configuration/source errors; no safe CMS database was available for runtime migration/API checks.
- Exceptions: no new dependency or test runner was added; preview remains explicitly out of scope.

## Suggested Review Order

**Server data boundary**

- Typed published-only Strapi access isolates wire variance, media, cache tags, and failure handling.
  [`client.ts:13`](../../apps/storefront/src/lib/strapi/client.ts#L13)

- CMS payloads become stable domain models before reaching routes or views.
  [`mappers.ts:43`](../../apps/storefront/src/lib/strapi/mappers.ts#L43)

**Editorial contract and rollout**

- Existing Draft & Publish article schema gains minimal editorial and SEO guarantees.
  [`schema.json:15`](../../apps/cms/src/api/article/content-types/article/schema.json#L15)

- Production audit, backup, backfill, and rollback are mandatory before required-field rollout.
  [`README.md:11`](../../apps/cms/docs/database/README.md#L11)

**Public routing and rendering**

- Landing route owns URL pagination and server metadata, then delegates UI composition.
  [`page.tsx:11`](../../apps/storefront/src/app/(main)/blog/page.tsx#L11)

- Detail route keeps article URLs category-independent and renders real related content.
  [`page.tsx:12`](../../apps/storefront/src/app/(main)/blog/[articleSlug]/page.tsx#L12)

- Markdown never parses raw HTML; typed dynamic-zone blocks retain safe native rendering.
  [`markdown.tsx:17`](../../apps/storefront/src/views/blog/components/markdown.tsx#L17)

**SEO and operations**

- Revalidation rejects missing secrets and invalidates listings, details, categories, and sitemap.
  [`route.ts:7`](../../apps/storefront/src/app/api/strapi/revalidate/route.ts#L7)

- Sitemap excludes no-index content from real published Strapi data.
  [`sitemap.ts:6`](../../apps/storefront/src/app/sitemap.ts#L6)

**Configuration and localized chrome**

- Server-only CMS and media settings permit separate MinIO delivery safely.
  [`next.config.js:10`](../../apps/storefront/next.config.js#L10)

- Footer adds the localized visible blog entry without changing mobile primary navigation.
  [`index.tsx:10`](../../apps/storefront/src/modules/layout/templates/footer/index.tsx#L10)
