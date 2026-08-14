---
title: 'Diagnose and fix production Header category navigation loss'
type: 'bugfix'
created: '2026-08-15'
status: 'draft'
review_loop_iteration: 1
baseline_commit: '9e763f6464a986203327e6f86ae44b007b2e6a61'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/apps/storefront/docs/platform/server-client-boundaries.md'
  - '{project-root}/apps/storefront/docs/platform/service-routing.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** In production, Header root-category links were reported to appear on a hard load but disappear after App Router client navigation. The Server Component currently catches every category request/transform failure and supplies an empty array, making an infrastructure or RSC failure indistinguishable from a legitimate empty category set.

**Approach:** Retain successful Navbar category results with Next.js 15's server Data Cache and use stale-on-error behavior as an availability boundary. Keep fresh success, legitimate empty success, stale-on-error, and cold failure operationally distinct; continue tracing the original upstream/RSC failure instead of treating cache availability as its root-cause fix.

## Boundaries & Constraints

**Always:** Use a real `next build` plus `next start` verification with a desktop (`md`+) viewport; inspect the `(main)` layout, RSC response/DOM, Axios server origin, request outcome, tree root count, and client prop state. Use Next 15.5.20's `unstable_cache` around only the successful Navbar category tree result, with an explicit cache key and revalidation contract. Preserve the shared Axios/service boundary, Persian RTL Header design, `LocalizedClientLink` prefetch policy, and all cart image/variant work. Keep diagnostics server-only, structured, scoped, and free of credentials, publishable-key values, response details, and error messages.

**Ask First:** Stop if a fix requires a Backend/API-contract change, production proxy/deployment change, a new dependency, client-side category refetch/state owner, or a global prefetch/caching policy change.

**Never:** Let a temporary category fetch failure crash `(main)` or masquerade as a successful empty catalog; overwrite last-known-good data on failure; introduce a client cache/refetch, `router.refresh`, reload, remount, polling, global prefetch change, `force-dynamic`, or `no-store` workaround; modify CSS or `CategoryNavigation` close-on-navigation behavior without evidence; edit Backend or `.playwright-cli/`; amend commits `cafeeb1` or `9e763f6`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Successful categories | Store API/tree yields categories | Return fresh ordered tree and update last-known-good server cache | Emit `SUCCESS_WITH_CATEGORIES` with safe counts. |
| Successful empty dataset | Store API/tree yields `[]` | Return the intentional empty dataset and render the existing simple Categories link | Emit `SUCCESS_WITH_EMPTY_DATASET`; do not call it a failure. |
| Failed stale revalidation | Cached successful result exists and fresh request fails | Keep/return last-known-good categories and keep the page available | Emit `FETCH_FAILURE_WITH_LAST_KNOWN_GOOD` with safe phase/status metadata. |
| Cold failure | No successful cache entry and request/tree fails | Render existing simple Categories link without failing `(main)` | Emit `FETCH_FAILURE_WITHOUT_LAST_KNOWN_GOOD`; do not label it an empty catalog. |
| First SPA navigation | A same-layout `LocalizedClientLink` transition | Header remains present and preserves its populated category tree through a temporary fetch failure | Capture RSC/server request evidence and continue origin/root-cause diagnosis. |
| Browser Back/Forward | A completed category/product/cart route transition | Header category links remain visible and interactive | Verify DOM and computed visibility at desktop width. |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/app/(main)/layout.tsx` -- shared Header layout retained for all affected routes.
- `apps/storefront/src/modules/layout/templates/nav/index.tsx` -- Server Component and current error-to-empty fallback.
- `apps/storefront/src/modules/layout/templates/nav/category-navigation.tsx` -- client prop-derived tree and close-on-pathname state.
- `apps/storefront/src/lib/data/categories.ts` and `src/lib/api/services/categories.ts` -- category data wrapper and Store API boundary.
- `apps/storefront/src/lib/api/client.ts`, `config.ts`, and `src/lib/routing/urls.ts` -- Axios construction and server/browser commerce-origin contract.
- `apps/storefront/src/views/category/utils/index.ts` -- non-mutating category-tree transformation.
- `apps/storefront/scripts/` -- existing dependency-free script location for focused cache-contract regression coverage.

## Tasks & Acceptance

**Execution:**

- [ ] Resolve the observability boundary before implementation: `unstable_cache` preserves stale values but does not expose a supported fresh/stale/cache-miss result bit. Do not claim `FETCH_FAILURE_WITH_LAST_KNOWN_GOOD` from an unprovable callback context; use an explicitly approved server-side marker or durable cache integration if exact state-labelled telemetry is required across process restarts.
- [ ] `apps/storefront/src/lib/data/categories.ts` or a narrow server-only Navbar-category companion -- define the reusable server loading boundary using `unstable_cache`; cache only resolved category trees, preserve order/tree behavior, and emit the four safe outcome events only where their state can be proved.
- [ ] `apps/storefront/src/modules/layout/templates/nav/index.tsx` -- consume the explicit Navbar category outcome so cold failure uses the intentional simple Categories fallback without a shared-layout error and does not mislabel it as a successful empty catalog.
- [ ] `apps/storefront/scripts/test-navbar-category-cache.mjs` and minimal testable helper(s) -- cover successful cache fill, failure serving last-known-good, failure non-overwrite, cold fallback, and legitimate empty success without adding a test framework.
- [ ] Relevant storefront runtime/test harness -- reproduce the production navigation matrix with a controlled temporary Store API failure after a successful category result; separately record whether the original live failure and its upstream origin can be reproduced.

**Acceptance Criteria:**

- Given a successful category fetch, when its tree has categories, then it populates last-known-good and reports `SUCCESS_WITH_CATEGORIES`.
- Given a successful category fetch, when its tree is empty, then it returns the intentional empty dataset, reports `SUCCESS_WITH_EMPTY_DATASET`, and uses the existing simple Categories link.
- Given a temporary failure after a successful cache entry exists, when a stale entry is served, then it reports `FETCH_FAILURE_WITH_LAST_KNOWN_GOOD`, returns the prior ordered tree, and does not fail `(main)`.
- Given a category request fails before any successful cache entry exists, when Nav renders, then it reports `FETCH_FAILURE_WITHOUT_LAST_KNOWN_GOOD` and intentionally renders the simple Categories link without a storefront-wide error.
- Given repeated production SPA navigation after a populated Header, when the Store API temporarily fails during revalidation, then Header categories do not collapse to an empty navigation; hard load, SPA navigation, Back, and Forward retain consistent semantics.
- Given the original reported production transition is available, when it is reproduced, then the originating API/origin/RSC/cache cause is recorded and corrected independently of stale-on-error availability.

## Spec Change Log

- 2026-08-15: Review exposed that rethrowing a Nav category failure would convert a Header availability issue into a shared-layout outage. The user selected an explicit server-side stale-on-error contract; retain the native successful-result cache, cold-failure fallback, four safe outcome states, and continued underlying-cause investigation. Avoid reverting to silent `catch(() => [])` or client-side recovery.

## Design Notes

The initial investigation excludes the leading client-side explanations: `CategoryNavigation` only derives from `categories`, its pathname effect closes the menu but never clears data, its sorting/tree helpers clone rather than mutate, and desktop CSS is route-invariant. `LocalizedClientLink` has `prefetch={false}`. Local and live production `/ → /categories/dog` both retained two visible root links, so the original live failure remains non-reproducible.

`unstable_cache` is the accepted Next 15 primitive for Axios-backed server data: it writes only resolved values, keeps a stale successful value if background revalidation fails, and lets a cold failure propagate to the owner. Its public API returns only the value, not whether that value was fresh, stale, or from a miss; a cache callback is invoked for both cold and stale revalidation. Therefore the native primitive alone can guarantee the required availability behavior but cannot truthfully emit the requested exact stale-versus-cold diagnostic labels in every process/restart topology. Also, rethrowing a raw Axios error can cause Next's stale-revalidation handler to log it; any rethrow must be sanitized after the structured safe event is recorded. A cold-failure owner catch must map only to the existing visual fallback while preserving an explicit failure outcome in server diagnostics. An in-process marker would not be authoritative after a restart; exact durable state-labelled telemetry needs an explicitly approved durable server cache/integration, not hidden client recovery.

## Verification

**Commands:**

- `pnpm --filter @petshop/storefront build` -- production compilation succeeds.
- `pnpm --filter @petshop/storefront start` -- decisive verification runs under the built server, not `next dev`.
- `pnpm --filter @petshop/storefront lint` -- changed storefront code has no new diagnostics.
- `node --experimental-strip-types apps/storefront/scripts/test-navbar-category-cache.mjs` -- all cache-state regression cases pass.
- `git diff --check` -- no whitespace errors.

**Manual checks:**

- At desktop width under `next start`, capture Header DOM/data evidence for hard load and `/ → /cart → /`, root-category/product/cart/account transitions, Back, and Forward. With a controlled failure after a successful cache result, verify stale categories remain visible; on cold failure, verify only the intentional simple Categories link appears and `(main)` remains usable. Record whether the original live failure itself can be reproduced and its exact source, destination, navigation type, RSC state, and upstream cause.
