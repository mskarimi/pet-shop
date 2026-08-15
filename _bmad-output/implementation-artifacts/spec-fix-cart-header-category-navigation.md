---
title: 'Diagnose and fix missing Header category roots on cart'
type: 'bugfix'
created: '2026-08-15'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'c6d24e86fd320bec1a87b32e24770fc6cb0b7f10'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/apps/storefront/docs/platform/routing.md'
  - '{project-root}/apps/storefront/docs/platform/server-client-boundaries.md'
  - '{project-root}/apps/storefront/docs/ui/styling-and-responsive.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** On `/cart`, the Header does not show the controlled environment's two root category links, `سگ` and `گربه`, while the rest of the Storefront does. This may be a data-availability, fallback, responsive-visibility, or layout issue; the prior shared `unstable_cache` change is not presumed responsible.

**Approach:** Reproduce only `/` and `/cart` under one production-equivalent storefront runtime and the same desktop viewport. Classify the observed state from DOM, computed CSS, and server availability evidence before making the smallest source change that corrects the proven cause.

## Boundaries & Constraints

**Always:** Retain the shared `(main)` layout/Header structure, public argument-free `navbar-categories-v1` `unstable_cache` contract (3600 seconds), cache only successful category trees, valid successful empty response, and cold-failure simple Categories-link fallback. Preserve RTL and the intentional below-`md` hidden desktop category navigation. At desktop width, verify `/` and `/cart` with the same browser/runtime; record category-link DOM count/text/visibility, parent display, viewport width, fallback presence, and Nav category count/outcome. Use existing server-only diagnostic events without secrets and keep the cache, online payment, wallet checkout, and wallet top-up independently scoped.

**Ask First:** Stop if resolution requires a backend/API contract change, a cache-contract redesign, a new dependency or test framework, client-side category refetch/state, global navigation/prefetch policy, deployment change, or a responsive redesign beyond the proven route-specific cause.

**Never:** Do not remove or blindly alter `hidden ... md:flex`; conflate data absence with CSS/layout invisibility; expand validation into the prior navigation matrix; introduce `router.refresh`, polling, page reload, force-dynamic/no-store, or amend/revert commits `cafeeb1`, `9e763f6`, or `606d37b`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Shared desktop header | `/` and `/cart` at the same width of at least 1024px; Nav receives populated roots | Both routes render two visible `nav-category-link` roots with texts `سگ` and `گربه` | Classify any mismatch by its actual data, fallback, or CSS cause before editing. |
| Intended narrow layout | Either route below `md` | Desktop category container may be hidden consistently; this is not a route-specific data failure | Inspect exact failing width only if report implicates it. |
| Legitimate/cold availability fallback | Loader returns successful `[]` or throws before usable cache | Existing simple `nav-categories-link` is rendered without crashing shared layout | Preserve the semantic difference in server diagnostics; do not make failure a cacheable empty result. |
| Layout restriction | Links exist and Nav receives populated categories but are not visible on `/cart` at desktop | Correct only the specific route-dependent CSS/layout rule and retain normal responsive behavior | Recheck computed display, visibility, opacity, width, and overflow on both routes. |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/app/(main)/layout.tsx` -- shared `Nav` above all `(main)` children, including `/cart`.
- `apps/storefront/src/app/(main)/cart/page.tsx` and `src/views/cart/` -- the cart route/view whose layout interaction must be inspected.
- `apps/storefront/src/modules/layout/templates/nav/index.tsx` -- server Nav; passes availability categories to desktop-only `CategoryNavigation`.
- `apps/storefront/src/modules/layout/templates/nav/category-navigation.tsx` -- client-rendered root links, simple fallback, and category wrapper styles/test IDs.
- `apps/storefront/src/lib/data/navbar-categories.ts` and `src/lib/data/navbar-category-loader.ts` -- server availability boundary, diagnostics, tree loader, and `unstable_cache` contract.
- `apps/storefront/scripts/test-navbar-category-cache.mjs` -- existing dependency-free cache/availability regression harness to extend only if code behavior changes.

## Tasks & Acceptance

**Execution:**
- [x] Storefront runtime and existing Header/cart code -- ran one production build/start instance and inspected only `/` then `/cart` at the same 1280px desktop viewport. Both rendered two visible root links (`سگ`, `گربه`), no simple fallback, and the desktop category wrapper was `display:flex`; this controlled runtime does not reproduce a route-specific failure, so no source cause is proven.
- [x] Proven owning file(s) under `apps/storefront/src/` -- no source change: the controlled reproduction proves no route-specific data, cache, CSS, or layout cause, so a production change would be unsupported.
- [x] `apps/storefront/scripts/test-navbar-category-cache.mjs` or a narrowly matching existing test seam -- existing dependency-free availability/cache harness passes; no behavior changed, so no regression case was added.

**Acceptance Criteria:**
- Given the controlled environment at the same desktop viewport, when `/` and `/cart` load under the same production storefront runtime, then both show the same two visible root Header links, `سگ` and `گربه`.
- Given category data exists on `/cart`, when Header is inspected, then category links are neither replaced with the simple fallback nor hidden by a route-specific CSS/layout rule.
- Given the viewport is below `md`, when either route is inspected, then the intentional desktop-navigation visibility behavior remains consistent across routes.
- Given category loading has a legitimate empty result or cold upstream failure, when Nav renders, then the existing availability semantics remain intact.

## Spec Change Log

## Design Notes

The current source proves `/cart` shares its Header through `(main)/layout.tsx`; its page itself only renders `CartView`. It also proves the desktop category wrapper is `hidden ... md:flex`, while `CategoryNavigation` maps a non-empty prop to `data-testid="nav-category-link"` roots and maps an empty prop to `nav-categories-link`. Runtime evidence must decide which of those branches actually explains the report.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront build` -- passed; existing lint warnings only.
- `NODE_ENV=production pnpm --filter @petshop/storefront start` -- one built instance served the bounded `/` and `/cart` inspection.
- `node apps/storefront/scripts/test-navbar-category-cache.mjs` -- passed: 7/7 cases. (The prior `--experimental-strip-types` form is invalid with the local Node 20.20.2.)
- `git diff --check` -- passed.

**Manual checks:**
- At 1280×800, `/` then `/cart` each had two visible `nav-category-link` elements (`سگ`, `گربه`), with fallback absent. Their desktop wrapper was `display:flex`, visible, opacity `1`; on `/cart` wrapper width was `164.24px`, and its link list was `display:flex`, visible, opacity `1`, width `99.03px`, and `overflow-x:auto`. Build diagnostics recorded a successful category request with 98 raw categories and two roots. No broad navigation campaign was run.

## Suggested Review Order

**Diagnosis contract**

- Approved bounded criteria and evidence-first no-change rule.
  [spec-fix-cart-header-category-navigation.md:16](spec-fix-cart-header-category-navigation.md#L16)

**Reproduction evidence**

- Recorded production result establishes why no source edit was made.
  [spec-fix-cart-header-category-navigation.md:52](spec-fix-cart-header-category-navigation.md#L52)

- Focused automated cache contract remains intact.
  [spec-fix-cart-header-category-navigation.md:72](spec-fix-cart-header-category-navigation.md#L72)
