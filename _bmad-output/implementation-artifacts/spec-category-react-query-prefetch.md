---
title: 'Prefetch category-page data through React Query'
type: 'refactor'
created: '2026-07-26'
status: 'done'
baseline_commit: 'dc20cb160873be361a4685c5c96212fb054e15aa'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
---

<frozen-after-approval reason="user requested this focused correction">

## Intent

**Problem:** Category routes call category data wrappers directly for page rendering, while catalog products already use React Query prefetch and hydration conventions.

**Approach:** Move category hierarchy/detail page-data requests to typed shared React Query options and fetch them through the route QueryClient without changing metadata, URLs, filters, SSR, or client behavior.

**Never:** Add client request waterfalls, duplicate services/keys, change Medusa contracts, alter category filtering, or replace Next metadata/static generation with client queries.

</frozen-after-approval>

## Tasks & Acceptance

- [x] Add typed category hierarchy/detail query options using current service fields and stable keys.
- [x] Prefetch category route data with the server QueryClient; preserve `notFound()` and existing props.
- [x] Record validation and final BMAD status.

## Verification

- `corepack pnpm --filter @petshop/storefront exec tsc --noEmit`
- `corepack pnpm --filter @petshop/storefront lint`
- `corepack pnpm --filter @petshop/storefront build`
- `git diff --check`

## Implementation Record

`queries/categories.ts` is shared (not client-only) and now owns `categoryHierarchyQueryOptions` and `categoryByHandleQueryOptions`, both backed by the existing category service and current response fields. `queryKeys.categories.hierarchy` prevents the page hierarchy from sharing an ambiguous generic list key. The dynamic category route fetches the selected category and hierarchy concurrently through its server QueryClient; the category-index route fetches the hierarchy the same way. Existing `getCategoryByHandle`/`listCategories` calls remain only in static-param and metadata functions, which are Next.js build/metadata boundaries rather than page UI state.

No category URL, filter, breadcrumb, SSR, crawler, product-prefetch, or client-side behavior changed. The React Query prefetch preserves the server-first route and introduces neither `useEffect` nor a browser request waterfall.

**Validation:** `corepack pnpm --filter @petshop/storefront build` passed and generated category routes. `git diff --check` passed. Focused TypeScript output contains no changed category-query route/file diagnostics; the normal typecheck remains blocked by existing TS6 config and unrelated project errors. Lint remains blocked before analysis by the existing `eslint-config-next/core-web-vitals` ESM-resolution issue.

**Navigation follow-up:** Sidebar category transitions reuse the client grid component while their server hydration state and query key change. `CategoryProductGrid` now has a key derived from the resolved category ID and sort option, forcing a fresh grid/query observer for each destination and preventing a prior pending grid instance from persisting as skeleton-only.

## Project Rule Compliance

- Reviewed: `AGENTS.md`, `apps/storefront/AGENTS.md`, category route/view/data/service/query callers, generated OpenAPI, and query-key conventions.
- Applied: existing service client, query-key ownership, server QueryClient, server-first rendering, unchanged data shapes and URL behavior.
- Exceptions: no implementation exception; existing lint/type tooling failures are recorded above.
