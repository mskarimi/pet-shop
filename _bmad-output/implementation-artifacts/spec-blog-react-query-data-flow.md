---
title: 'Manage blog API data with React Query'
type: 'refactor'
created: '2026-07-28'
status: 'done'
baseline_commit: '14555992d98e6b16bb763e6ef24bb0f6d3cb0311'
review_loop_iteration: 0
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/apps/storefront/docs/architecture/blog-system.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The main blog listing, category listing, and article routes call the server-only Strapi client directly and do not share their read state with React Query. The homepage alone has a React Query-backed blog API flow, creating inconsistent client data ownership.

**Approach:** Add a narrowly scoped, published-only internal blog read API and typed React Query options for listing, category, and article data. Keep Strapi as the sole server-side CMS boundary; server-prefetch and hydrate the route data so the initial rendered page, SEO metadata, article Markdown, and user-visible results are unchanged.

## Boundaries & Constraints

**Always:** Keep route pages server-first and retain metadata/not-found ownership; fetch only published Strapi content and map it exclusively in `src/lib/strapi`; use query keys only from `src/queries/keys.ts`; reuse query options for cache hydration; preserve ISR tags, pagination URLs, RTL/i18next, safe Markdown, article-view tracking, related-article behavior, and existing loading/error/empty states.

**Ask First:** Changing the public blog URL scheme, pagination behavior, CMS/Strapi schema or permissions, cache freshness period, visible copy/design, or adding a dependency.

**Never:** Expose Strapi URLs/tokens/raw payloads to browsers; call Strapi from a client component; move metadata/not-found to the client; fetch drafts; add component-level `useEffect` fetching; merge the article-view mutation into read-data handling; use raw HTML rendering for Markdown.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Main listing | `/blog?page=N` with published content | Hydrated query renders the same cards, categories, and URL pagination for page N | Existing route error boundary remains the initial-fetch fallback; client refetch failure retains cached data/error state safely |
| Category listing | Valid category slug and page | Hydrated query renders category metadata, cards, and pagination | Missing category remains a server `notFound`; published empty category retains its current empty state |
| Article detail | Valid article slug | Hydrated article and related list render the same JSON-LD, safe blocks, and one-time view tracker | Missing article remains a server `notFound`; a later query failure does not expose CMS details |
| CMS/API failure | Strapi read failure or invalid internal JSON | Internal endpoint returns a generic failure response only | No token, CMS URL, raw response, or draft data reaches the browser |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/lib/strapi/client.ts` -- existing published-only, mapped Strapi read boundary and ISR tags.
- `apps/storefront/src/app/(main)/blog/page.tsx` -- main listing route, metadata, and server prefetch boundary.
- `apps/storefront/src/app/(main)/blog/category/[categorySlug]/page.tsx` -- category metadata/not-found and listing route.
- `apps/storefront/src/app/(main)/blog/[articleSlug]/page.tsx` -- article metadata/not-found, related content, and detail route.
- `apps/storefront/src/app/api/blog/homepage/route.ts` and `src/lib/blog/homepage.ts` -- existing internal API/service contract to follow.
- `apps/storefront/src/queries/keys.ts` and `src/queries/blog.ts` -- canonical query-key and blog-query ownership.
- `apps/storefront/src/views/blog/{index,category,article}.tsx` -- server-presented blog composition that will consume hydrated query data at the lowest appropriate client boundary.
- `apps/storefront/docs/architecture/blog-system.md` -- canonical description of the resulting read-data flow.

## Tasks & Acceptance

**Execution:**
- [x] `apps/storefront/src/app/api/blog/**/route.ts` -- add minimal published-only read endpoints that call the existing Strapi client and emit only mapped models plus generic errors.
- [x] `apps/storefront/src/lib/blog/*.ts` -- add typed browser services that validate the internal endpoint payloads without duplicating Strapi mappings.
- [x] `apps/storefront/src/queries/keys.ts` and `apps/storefront/src/queries/blog.ts` -- define parameterized main/category/article query keys, reusable options, and hooks with the established cache policy.
- [x] `apps/storefront/src/app/(main)/blog/**/page.tsx` -- preserve server metadata/not-found checks, seed a fresh query client from the existing server reads, and hydrate each corresponding view without duplicate initial browser requests.
- [x] `apps/storefront/src/views/blog/**` -- introduce only the smallest client query boundaries needed to render the hydrated data, keeping presentational components and all existing states/markup stable.
- [x] `apps/storefront/docs/architecture/blog-system.md` -- replace the obsolete no-refetch rule with the verified server-prefetch/hydration/internal-route contract.

**Acceptance Criteria:**
- Given a valid main page, category page, or article slug, when the route first renders, then it has the same server-rendered SEO/content and its matching React Query cache is hydrated without browser-to-Strapi access.
- Given malformed page input, absent article/category, empty results, or initial CMS outage, when the route is requested, then current normalization, `notFound`, empty UI, and route error behavior remain intact.
- Given an internal blog API response or later query failure, when browser code processes it, then it accepts only expected mapped shapes and reports a generic failure without leaking server-only information.
- Given an article page render, when the client hydrates or refetches data, then the existing one-per-session view mutation remains independent and is not duplicated.

## Design Notes

The existing homepage establishes the correct split: a server route reads mapped Strapi data, seeds React Query, and its client hook calls a same-origin internal endpoint only for subsequent query work. Blog listing/detail should apply that split without changing the underlying CMS fetcher. Route metadata and `notFound` deliberately stay on direct server reads because React Query’s browser service cannot safely own either responsibility.

## Verification

**Commands:**

- `pnpm --filter @petshop/storefront exec tsc --noEmit` -- expected: TypeScript succeeds without suppressed errors.
- `pnpm --filter @petshop/storefront lint` -- expected: storefront lint succeeds.
- `pnpm --filter @petshop/storefront build` -- expected: production route build succeeds.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**

- Inspect `/blog`, a paginated blog URL, a category URL, and an article URL for hydrated initial content, loading/error/empty states, Persian/RTL responsiveness, metadata/JSON-LD, safe Markdown/media, no CMS secrets in browser responses, and one article view increment per browser session.

## Suggested Review Order

**Published read boundary**

- Internal handlers expose mapped, published-only CMS results without secrets.
  [routes](../../apps/storefront/src/app/api/blog/listing/route.ts#L1)

- Browser service validates every API payload before React Query receives it.
  [read.ts:124](../../apps/storefront/src/lib/blog/read.ts#L124)

**Hydrated query ownership**

- Main route seeds its exact listing key before rendering the client leaf.
  [page.tsx:46](../../apps/storefront/src/app/(main)/blog/page.tsx#L46)

- Query options centralize keys and browser data ownership.
  [blog.ts:18](../../apps/storefront/src/queries/blog.ts#L18)

- Listing and category leaves render hydrated data and retain it on refetch errors.
  [listing-query-content.tsx:26](../../apps/storefront/src/views/blog/components/listing-query-content.tsx#L26)

**Article safety and presentation**

- Article route hydrates related content while retaining server-owned metadata and Markdown rendering.
  [page.tsx:49](../../apps/storefront/src/app/(main)/blog/[articleSlug]/page.tsx#L49)

- Related cards refresh through the hydrated article query; article blocks remain server-rendered.
  [article-related-query-content.tsx:9](../../apps/storefront/src/views/blog/components/article-related-query-content.tsx#L9)

**Architecture documentation**

- Canonical blog guidance records the server-prefetch and browser-query split.
  [blog-system.md:28](../../apps/storefront/docs/architecture/blog-system.md#L28)
