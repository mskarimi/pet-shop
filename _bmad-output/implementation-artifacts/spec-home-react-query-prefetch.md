---
title: 'Hydrate home-page catalog data with React Query'
type: 'refactor'
created: '2026-07-25'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'ae65c3ec7f8cbca6187909c9d66fe6743126a044'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The home view independently fetches categories and newest products through server data wrappers. It does not use the storefront's React Query cache, so its data-loading convention differs from other hydrated server/client boundaries and cannot be reused by client consumers without duplicate requests.

**Approach:** Define shared home query options and keys around the established category and product services, prefetch them on the server for the selected region, dehydrate the cache, and render the existing home sections from a small client-side data boundary. Preserve the current markup, real-data-only policy, category ranking, regional pricing, and graceful empty/error outcomes.

## Boundaries & Constraints

**Always:** Reuse `categoryService`/`productService`, `createQueryClient`, `HydrationBoundary`, and key factories in `src/queries/keys.ts`; use one identical query option for server prefetch and client consumption; fetch 1,000 categories and the eight newest products in the Iran region with the established product fields/order; keep the page route server-first and send only serializable hydration state across the boundary.

**Ask First:** Expanding the home data set, changing product sort/filter semantics, adding a user-visible loading/error state, or altering API contracts/services.

**Never:** Construct URLs in components, add a second HTTP client or dependencies, duplicate data into local state, hard-code category IDs/handles, show fabricated product/category content, expose server cookie/JWT helpers to the browser, or silently change the home layout/copy.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Initial home request | Valid resolved Iran region; categories and products available | Server prefetches both queries concurrently and the hydrated client view renders ranked category sections and newest products from its query cache | N/A |
| One catalog query fails | Category or product request rejects | The successful data still renders; the failed query is represented as an empty list, matching current page behavior | No unhandled route failure or fabricated fallback |
| Client cache becomes stale | Hydrated query exceeds its configured stale time | React Query may refresh using the same service/options and update only its associated home data | Preserve the last successful data while retry policy applies |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/app/(main)/page.tsx` -- server route that resolves the Iran region and delegates home rendering.
- `apps/storefront/src/views/home/index.tsx` -- current server-only composition and location for the server prefetch/hydration boundary.
- `apps/storefront/src/views/home/services/index.ts` -- existing newest-product request semantics to migrate into reusable query options.
- `apps/storefront/src/queries/keys.ts` -- sole owner of category/product cache-key factories.
- `apps/storefront/src/queries/categories.ts` and `apps/storefront/src/queries/products.ts` -- existing service-backed query-hook conventions.
- `apps/storefront/src/lib/react-query/query-client.ts` -- fresh per-server QueryClient factory.

## Tasks & Acceptance

**Execution:**
- [x] `apps/storefront/src/queries/keys.ts` -- add explicit, typed home category and region-scoped newest-product keys without changing existing generic list-key behavior.
- [x] `apps/storefront/src/queries/home.ts` -- add reusable `queryOptions` and hooks for the fixed category hierarchy and newest regional products; keep response extraction, query functions, fields, limit, order, retry/staleness ownership, and error propagation in the query layer.
- [x] `apps/storefront/src/views/home/index.tsx` -- retain server composition, create a server QueryClient, prefetch both home options concurrently, dehydrate it, and move query-consuming section composition to the lowest client boundary; derive the current ranked category tree from queried categories and preserve `[]` fallbacks for independently failed requests.
- [x] `apps/storefront/src/views/home/services/index.ts` -- remove it if its data-fetching responsibility is fully replaced and it has no remaining callers; do not leave a second home product request path.

**Acceptance Criteria:**
- Given an Iran region with catalog data, when `/` first renders, then the server prefetches the exact category and newest-product queries and the client home composition reads the same hydrated cache entries without an initial duplicate request.
- Given category or product fetch fails independently, when the home page renders, then only the affected data-driven section is omitted/empty as it is today and the other section remains usable.
- Given the cache is refreshed in the browser, when React Query refetches either home resource, then it uses the shared query option/key and the region-specific product result never replaces data for another region.
- Given existing home sections receive their props, when this refactor ships, then category rank ordering, region-calculated product prices, RTL markup, and existing real-content-only behavior are unchanged.

## Design Notes

Use `queryOptions` in a dedicated home query module because the current generic category/products hooks are service-backed but do not expose options reusable for server prefetch. Server error handling must convert each rejected prefetch to its own empty cached result (or an equivalent intentional empty render path); `prefetchQuery` alone does not throw, so the design must avoid treating an error-state dehydration as a successful `[]` value. The client boundary should be limited to the component that calls the query hooks; `HomeView` and the route remain server components.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront lint` -- expected: no lint errors attributable to this change.
- `pnpm --filter @petshop/storefront build` -- expected: home route compiles and the server/client boundary is valid.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:** Load the home page with populated data, with categories unavailable, with products unavailable, and after cache staleness; confirm one initial hydrated data source, preserved RTL/responsive layout, no fabricated content, and no uncaught page error.

## Suggested Review Order

**Server hydration boundary**

- Prefetches independent catalog data, preserves failure isolation, and dehydrates only the cache.
  [index.tsx:20](../../apps/storefront/src/views/home/index.tsx#L20)

- Consumes the hydrated cache at the lowest client boundary while retaining existing presentation.
  [home-content.tsx:15](../../apps/storefront/src/views/home/home-content.tsx#L15)

**Shared query contract**

- Keeps exact server/client query functions, fields, ordering, and region separation together.
  [home.ts:18](../../apps/storefront/src/queries/home.ts#L18)

- Names dedicated home cache entries without changing generic product/category list behavior.
  [keys.ts:17](../../apps/storefront/src/queries/keys.ts#L17)
