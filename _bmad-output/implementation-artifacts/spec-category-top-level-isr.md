---
title: 'Statically generate top-level category pages with hourly ISR'
type: 'feature'
created: '2026-07-26'
status: 'in-review'
review_loop_iteration: 0
baseline_commit: 'dc20cb160873be361a4685c5c96212fb054e15aa'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/apps/storefront/docs/platform/routing.md'
  - '{project-root}/apps/storefront/docs/platform/server-client-boundaries.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The dynamic category route must have its top-level category pages prepared at build time and refreshed on a defined schedule, so the primary category landing pages are available as static pages without making every nested category a static build target.

**Approach:** Keep the existing top-level-category static-parameter selection used by the category hierarchy/sidebar convention, configure the route for one-hour incremental static regeneration, and allow only generated category handles.

## Boundaries & Constraints

**Always:** Keep the route server-first; use the existing `listCategories` data wrapper only for build-time static parameters; preserve the hierarchy/detail React Query query options, metadata, crawler handling, URLs, and selected-child query parameter. Define the revalidation duration in seconds and disable dynamic route parameters using Next.js route-segment configuration.

**Ask First:** Halt if implementing the request would require changing the category API contract, category data fields, URL structure, a query key, client component behavior, or the existing non-top-level fallback behavior.

**Never:** Generate child categories as additional `/categories/[category]` static parameters or serve ungenerated category handles; introduce client-side caching or fetching; change the sidebar UI, translations, money handling, authentication, or unrelated dirty files.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Top-level category | Category has no parent and is not represented as a child | Its handle is emitted by `generateStaticParams` for its main category page. | An absent category list produces no generated parameters. |
| Ungenerated category path | A category handle is not returned by `generateStaticParams` | The route resolves as not found rather than dynamically rendering a new category page. | Next.js handles the 404 according to the existing route boundary. |
| Page regeneration | A statically generated category page is older than one hour | The next request revalidates the route according to Next.js ISR behavior. | Existing data/not-found behavior remains authoritative. |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/app/(main)/categories/[category]/page.tsx` -- server route that owns static parameters, metadata, route rendering, and ISR configuration.
- `apps/storefront/src/lib/data/categories.ts` -- existing server data wrapper used by `generateStaticParams`.
- `apps/storefront/src/views/category/utils/index.ts` -- establishes the equivalent top-level tree convention consumed by the category sidebar.
- `apps/storefront/src/views/category/components/category-sidebar.tsx` -- caller/UI evidence that root category handles represent the primary category pages.

## Tasks & Acceptance

**Execution:**

- [x] `apps/storefront/src/app/(main)/categories/[category]/page.tsx` -- add route-segment one-hour `revalidate` and `dynamicParams = false` exports while retaining the existing root-category static parameter implementation -- makes only the primary category routes static and periodically fresh without changing data or navigation behavior.

**Acceptance Criteria:**

- Given the category hierarchy includes root and nested categories, when Next.js builds the dynamic category route, then only the root/level-0 category handles are returned as static parameters.
- Given a category route was statically generated, when it is served after its one-hour revalidation interval, then Next.js is permitted to regenerate it with the existing route data flow.
- Given an ungenerated `/categories/[category]` handle is requested, when `dynamicParams` is disabled, then the route returns the existing not-found response instead of dynamically rendering a category page.
- Given a nested category is selected through the existing `category` query parameter on a generated root page, when the category page renders, then its URL, selected state, metadata, and data queries are unchanged.

## Spec Change Log

## Design Notes

The established category URL model has one path segment for the root category and represents descendants with the `category` search parameter. The static-parameter list must therefore mirror `getTopLevelCategories` rather than flattening the hierarchy. `dynamicParams = false` enforces that URL model at the route boundary, and route-level `revalidate = 3600` keeps generated pages fresh without changing fetch-level caching or the API contract.

## Verification

**Commands:**

- `pnpm --filter @petshop/storefront lint` -- expected: lint completes without diagnostics caused by the changed category route.
- `pnpm --filter @petshop/storefront build` -- expected: production build accepts the route-segment configuration and generates the category route only for level-0 category handles.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**

- Inspect `generateStaticParams` and the sidebar/tree helper to confirm only root category handles are static parameters and descendant navigation still uses the existing search parameter.
