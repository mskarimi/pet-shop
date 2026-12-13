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

## Local investigation — 2026-12-13

The intermittent production report remains open. Normal local navigation retained both layer-one links. Controlled local tests reproduced their absence in two conditions: a cold category API failure and a successful empty response. An empty success remained cached after the category API recovered.

| Environment and scenario | Observed result |
|---|---|
| Playwright, Next dev, guest, 1440px | Home → dog root → dog-food filter → product, then Back and Forward. Direct cart → Home → Account → Blog. Every sampled Header showed `سگ` and `گربه` in order with no fallback. In-app transitions kept the same browser document. |
| Playwright, 768px / 767px / 390px | Both roots visible at 768px. Both links present in the DOM and hidden at 767px and 390px, consistent with the desktop breakpoint. |
| Existing standalone build, isolated cache, category API returns HTTP 503 | Direct `/` returned HTTP 200 and only `nav-categories-link`. Server logged the upstream failure and fallback. |
| Standalone, category API returns HTTP 200 with an empty list | Direct `/account` returned HTTP 200 and the simple Categories link. Server logged zero raw categories and zero roots. After restoring Medusa responses, direct `/account` still rendered the fallback from the one-hour Data Cache. |
| Same standalone instance with empty data cached | Direct `/cart` and `/shipping` showed both root links with `x-nextjs-cache: HIT`. Both appear in this build's prerender manifest. The render cache can therefore show a populated Header while a request-rendered route shows an empty one. |
| Playwright, standalone, empty data cached, 1440px | Direct `/cart` and SPA `/cart` → `/account` showed both roots. Reloading `/account` showed only the fallback. SPA `/account` → Home retained the fallback. The shared Header persisted across each same-document transition. |
| Standalone, expired empty entry followed by healthy API | First direct `/account` still showed the fallback. Background revalidation returned 98 category records and two roots. The next request showed both links. |
| Standalone, expired populated entry followed by HTTP 503 | Two direct `/account` requests each returned HTTP 200 and both root links. The server logged failed background revalidation without invoking the cold fallback. |

The standalone checks used the existing local Next 15.5.20 build, a temporary loopback proxy that intercepted only `GET /store/product-categories`, and an isolated copy of the build cache. Cache expiry was simulated by aging the isolated cache file and starting a fresh process. The focused cache script passed 7/7. Production traffic and authenticated navigation were outside this run.

The [shared layout](../../apps/storefront/src/app/%28main%29/layout.tsx) supplies the Header, the [server cache](../../apps/storefront/src/lib/data/navbar-categories.ts) owns the category result, and the [navigation component](../../apps/storefront/src/modules/layout/templates/nav/category-navigation.tsx) maps that result to the layer-one links or fallback. The category API goes through the shared server Axios client and has no Header-specific React Query hook. The [tree builder](../../apps/storefront/src/lib/util/category-navigation.ts) treats a node with a missing parent as a root, and the [data wrapper](../../apps/storefront/src/lib/data/categories.ts) requests one page with a default limit of 100. The real local result had 98 records. Catalogs beyond the limit or with incomplete parent data need separate validation.

### Follow-up tasks

- [ ] **P0 — Capture the production failure at the request boundary.** Record source and destination, viewport, session type, direct load or SPA, Header root and fallback counts, HTML/RSC cache headers when available, and correlated server category outcome. Accept when a failing run can distinguish hidden links, empty success, cold upstream failure, and differing prerendered output using evidence without credentials or raw payloads.
- [ ] **P1 — Define recovery for transient empty data.** Determine whether a published catalog with zero roots is valid and which upstream signal can identify it. Accept when a genuine empty catalog keeps its intended fallback and a transient empty response cannot suppress the last usable roots for the full cache window. Cover cold and warm cache recovery with a real Next runtime.
- [ ] **P1 — Add a production-mode browser regression matrix.** Cover request-rendered and prerendered routes, direct load and reload, SPA navigation in both directions, Back/Forward, guest and signed-in states, and 767px/768px. Inject cold 503, expired populated cache plus 503, and empty success plus restored API. Assert ordered root texts, computed visibility and fallback separately, and compare the hydrated DOM with HTML/RSC when they differ.
- [ ] **P2 — Validate complete layer-one coverage.** Test a catalog exceeding the current 100-record request limit and a child whose parent falls outside the returned page. Accept when every published root appears exactly once, in rank order, and children stay out of the top row. Preserve links to nested categories in the mega menu.

## Independent verification matrix — 2026-12-13

An independent verification pass was executed against commit `4cfd3f1009a81217c341b2c3e242448453f98e5b` using Playwright (`Google Chrome` headless), the running local `next dev` server (port `8000`) for baseline checks, and a fresh isolated `next build` (`output: "standalone"`, `BUILD_ID: 6x8CsWg1crmFajdx5-gXb`) under `node server.js` on isolated loopback ports. The pre-existing `apps/storefront/.next` build (`18:39`) was not reused because `HEAD` contained two newer commits (`096ac312`, `4cfd3f10`) and `apps/storefront/.next` was actively owned by `next dev`. No application code, tests, dependencies, configuration, deployment files, local database records, or production resources were modified.

### Architecture, cache, and OpenAPI trace

1. **OpenAPI (`apps/storefront/openapidoc.json`)**: `GET /store/product-categories` is documented as a core Medusa Store API route (`200`, `400`, `401`, `403`, `404`, `default`); request/response schemas are intentionally omitted by the local generator.
2. **Data & cache flow**:
   - [Shared `(main)` layout](../../apps/storefront/src/app/%28main%29/layout.tsx) renders `<Nav />` ([nav/index.tsx](../../apps/storefront/src/modules/layout/templates/nav/index.tsx)).
   - `Nav` awaits `getNavbarCategoryAvailability()` ([navbar-categories.ts](../../apps/storefront/src/lib/data/navbar-categories.ts)), which wraps `createNavbarCategoryLoader(...)` ([navbar-category-loader.ts](../../apps/storefront/src/lib/data/navbar-category-loader.ts)) in `unstable_cache(..., ["navbar-categories-v1"], { revalidate: 3600 })`.
   - `listCategories()` ([categories.ts](../../apps/storefront/src/lib/data/categories.ts)) calls `categoryService.list` ([services/categories.ts](../../apps/storefront/src/lib/api/services/categories.ts)) for `GET /store/product-categories` with `limit: query?.limit || 100` (single page, no pagination loop) and `fields: "*category_children, *products, *parent_category, *parent_category.parent_category"`.
   - `getCategoryTree()` ([util/category-navigation.ts](../../apps/storefront/src/lib/util/category-navigation.ts)) flattens `category_children` only and excludes a node from roots only when its `parentId` is present in `categoriesById`; any node whose parent is missing or outside the single 100-record page is promoted into top-level roots.
   - `CategoryNavigation` ([category-navigation.tsx](../../apps/storefront/src/modules/layout/templates/nav/category-navigation.tsx)) sits inside `<div className="hidden min-w-0 items-center h-full md:flex">`, renders ordered `[data-testid="nav-category-link"]` roots (sorted by `rank`, then `fa` locale) with hover/focus mega menus (`MegaMenuPanel`), or renders `[data-testid="nav-categories-link"]` (`/categories`) when `categoryTree.length === 0`.
3. **Prerender manifest (`prerender-manifest.json` for `BUILD_ID: 6x8CsWg1crmFajdx5-gXb`)**:
   - **Prerendered static routes (1h ISR / 1y expire)**: `/cart` (data route `/cart.rsc`), `/shipping` (`/shipping.rsc`), `/returned` (`/returned.rsc`), `/sitemap.xml`, plus immutable `/_not-found` (`/_not-found.rsc`) and `/robots.txt`.
   - **Dynamic SSG with empty static paths**: `/products/[handle]` (`dynamicRoutes` empty; rendered on demand at request time).
   - **Request-rendered dynamic routes**: `/` (`export const dynamic = "force-dynamic"`), `/account` (cookies/auth), `/categories`, `/categories/[category]`, `/blog`, `/payment-result`.
4. **Unit regression suite**: `node --test apps/storefront/scripts/test-navbar-category-cache.mjs` passed `7/7`.

### Full verification matrix

| # | Scenario | Runtime | Viewport | Session | Route / Transition | Nav type | API / Cache condition | Expected result | Observed result | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| 1a | Healthy desktop nav | `next dev` (`:8000`) | 1440×900 | Guest | `/` → `/categories/dog` → `?category=dog-food` → `/products/simba-...` → Back ×2 → Forward ×2 | Direct then SPA / Back / Forward | Healthy Medusa (`98` raw, `2` roots) | Ordered `سگ` (`/categories/dog`), `گربه` (`/categories/cat`), visible, no fallback; child link reachable in mega menu (`43` child links); same `performance.timeOrigin` | Every step showed `سگ` and `گربه` in order, visible, `0` fallback; mega menu opened (`43` child links under `سگ`); identical `timeOrigin` (`1797180178602`) across SPA/Back/Forward | **Pass** |
| 1b | Healthy desktop nav | `next dev` (`:8000`) | 1440×900 | Guest | `/cart` → Home (`nav-home-link`) → Account (`nav-account-link`) → Blog (`nav-blog-link`) → Cart (`footer a[href="/cart"]`), plus direct & reload on 7 routes | Direct, SPA, Reload | Healthy Medusa | Ordered `سگ`, `گربه` visible, no fallback; in-app transitions retain same document (`1797180184840.6`); direct & reload match across `/`, category, product, `/cart`, `/account`, `/blog`, `/shipping` | All 27 dev-guest steps passed (`0` bad steps); all SPA steps kept `timeOrigin: 1797180184840.6`; all 7 direct and 7 reload checks showed `سگ`, `گربه` | **Pass** |
| 1c | Healthy desktop nav | `next dev` (`:8000`) | 1440×900 | Signed-in (`09123456789` via dev OTP) | Same 27-step sequence (Header account popover / `/account/profile`) | Direct, SPA, Back, Forward, Reload | Healthy Medusa; authenticated header (`hasSignedInTrigger: true`, `hasGuestAccountLink: false`) | Signed-in Header retains `سگ`, `گربه` in order across SPA, Back/Forward, direct, and reload | All 27 dev-signed-in steps passed (`0` bad steps); `timeOrigin` preserved (`1797180204949.3` and `1797180210860.3`); `/account` resolved to `/account/profile` | **Pass** |
| 1d | Healthy desktop nav | Isolated `next start` standalone | 1440×900 | Guest | Same 27-step sequence via loopback edge proxy | Direct, SPA, Back, Forward, Reload | Healthy Medusa via `passthrough` proxy (`98` raw, `2` roots) | Ordered `سگ`, `گربه` visible, no fallback; mega menu child link reachable (`43` child links); same `timeOrigin` for SPA/Back/Forward | All 27 standalone-guest steps passed (`0` bad steps); identical `timeOrigin` (`1797180228542` and `1797180234049.2`) across SPA/Back/Forward; all 7 direct & 7 reload checks showed `سگ`, `گربه` | **Pass** |
| 1e | Healthy desktop nav | Isolated `next start` standalone | 1440×900 | Signed-in (`09123456789` OTP) | `/account` OTP sign-in before desktop journey | Direct | Healthy Medusa (`OTP_REQUEST_COOLDOWN_SECONDS=120`, `OTP_MAX_REQUESTS_PER_PHONE=5`) | Sign in via dev OTP and verify full 27-step standalone signed-in journey | OTP step did not advance on `/account` due to active backend OTP cooldown/rate-limit after `1c`; authenticated standalone execution blocked | **Blocked** |
| 2a | Responsive breakpoint (`md` boundary) | `next dev` & standalone | 768×900 | Guest | `/`, `/cart`, `/account` | Direct | Healthy Medusa | `2` root links in DOM and visible (`display: flex` wrapper); `0` fallback | Both runtimes across all 3 routes: `2` DOM links, both visible (`true/true`), wrapper `display: flex`, `fallbackCount: 0` | **Pass** |
| 2b | Responsive breakpoint (below `md`) | `next dev` & standalone | 767×900, 390×844 | Guest | `/`, `/cart`, `/account` | Direct | Healthy Medusa | `2` root links present in DOM, intentionally hidden (`display: none` wrapper); `0` fallback | Both runtimes at `767×900` and `390×844` across all 3 routes: `2` DOM links, both hidden (`false/false`), wrapper `display: none`, `fallbackCount: 0` | **Pass** |
| 3a | Cold category API failure | Isolated standalone (fresh `fetch-cache`) | 1440×900 | Guest | `/account`, `/` | Direct | Proxy returns HTTP `503` on `GET /store/product-categories` | HTTP `200`, `0` roots, visible `nav-categories-link` fallback; server emits start, failed, and cold fallback events | Both `/account` and `/` returned HTTP `200`, `0` roots, `fallbackVisible: true` (`navFallbackMatches: 1` in HTML); server logged `navbar_categories_upstream_request_started`, `navbar_categories_upstream_request_failed`, and `navbar_category_fallback_used` (`reason: "upstream_failure_without_usable_cache"`) | **Pass** |
| 3b | Cold failure immediate recovery | Same standalone process (no restart) | 1440×900 | Guest | `/account`, `/` | Direct | Proxy switched back to `passthrough` (`98` raw, `2` roots) | Subsequent direct request recovers immediately without waiting 3600s because errors are not written to `unstable_cache` | Immediate `/account` and `/` requests returned HTTP `200` with `سگ`, `گربه` visible (`0` fallback) and logged `navbar_categories_upstream_request_succeeded` (`raw_category_count: 98, root_category_count: 2`) | **Pass** |
| 4a | Successful empty response | Isolated standalone (fresh `fetch-cache`) | 1440×900 | Guest | `/account` | Direct | Proxy returns HTTP `200` with `product_categories: []` | HTTP `200`, `0` roots, visible fallback, `raw_category_count: 0, root_category_count: 0`, no fallback-error event | Returned HTTP `200`, `0` roots, `fallbackVisible: true`; server logged `navbar_categories_upstream_request_succeeded` (`raw_category_count: 0, root_category_count: 0`) without `navbar_category_fallback_used` | **Pass** |
| 4b | Empty cache suppression before expiry | Same standalone process | 1440×900 | Guest | `/account` | Direct | Proxy restored to `passthrough`; cache not expired | Cached `[]` suppresses roots (`0` upstream requests) | Returned HTTP `200`, `0` roots, `fallbackVisible: true`, `proxyCallsDuringRequest: 0`, `0` new server category events | **Pass** |
| 4c | Expired empty cache recovery | Fresh standalone process (aged `fetch-cache` file) | 1440×900 | Guest | `/account` request #1, then request #2 | Direct | Only `fe7686c8...` (`revalidate: 3600`, body `[]`) `mtime` aged `-3720s`; proxy `passthrough` | Request #1 serves stale `[]` (fallback) and triggers background revalidation; request #2 serves `سگ`, `گربه` | Req #1 returned HTTP `200` with `0` roots and `fallbackVisible: true` while background revalidation logged `raw_category_count: 98, root_category_count: 2`; Req #2 returned HTTP `200` with `سگ`, `گربه` visible (`0` fallback) | **Pass** |
| 5a | Expired populated cache with upstream `503` | Fresh standalone process (warmed then aged) | 1440×900 | Guest | `/account` request #1, then request #2 | Direct | `fe7686c8...` (`84021` bytes, `2` roots) `mtime` aged `-3720s`; proxy returns HTTP `503` | Both requests return HTTP `200` with `سگ`, `گربه`; server logs upstream failure without `navbar_category_fallback_used`; populated entry survives on disk | Req #1 and Req #2 each returned HTTP `200` with `سگ`, `گربه` visible (`0` fallback); each triggered `navbar_categories_upstream_request_started` + `navbar_categories_upstream_request_failed` with no fallback event; `84021`-byte cache file remained intact | **Pass** |
| 5b | Recovery after `503` stale-on-error | Same then fresh aged process | 1440×900 | Guest | `/account` immediate after restore, and after re-aging | Direct | Proxy restored to `passthrough` | Immediate request preserves `سگ`, `گربه` and revalidates `98` records (`2` roots); fresh aged process also revalidates cleanly | Immediate request returned `سگ`, `گربه` and logged `raw_category_count: 98, root_category_count: 2`; fresh aged process also returned `سگ`, `گربه` on req #1 and #2 with `raw_category_count: 98, root_category_count: 2` | **Pass** |
| 6a | Prerendered vs request-rendered (cached `[]`) | Isolated standalone (build prerender HTML/RSC + empty `fetch-cache`) | 1440×900 | Guest | Direct `/cart`, `/shipping`, `/account`, `/` (HTML & RSC inspection) | Direct HTTP & browser | Data Cache seeded with `200 []` via `/account` | Prerendered `/cart` & `/shipping` serve `x-nextjs-cache: HIT` with build-time roots while dynamic `/account` & `/` serve empty fallback | `/cart` & `/shipping`: HTTP `200`, `x-nextjs-cache: HIT`, `x-nextjs-prerender: 1, 1`, `cache-control: s-maxage=3600, stale-while-revalidate=31532400`, `2` roots (`سگ`, `گربه` in HTML and RSC), `0` fallback. `/account` & `/`: `cache-control: private, no-cache, no-store, max-age=0, must-revalidate`, `0` roots, `fallbackVisible: true` (`navFallbackMatches: 1` in HTML) | **Pass** |
| 6b | Prerendered vs dynamic SPA sequence (cached `[]`) | Same standalone instance | 1440×900 | Guest | Direct `/cart` → SPA `/account` → Reload `/account` → SPA `/`; also Direct `/account` → SPA `/cart` (Footer) | Direct, SPA, Reload | Data Cache holds `200 []` | Shared `(main)` layout persists across same-document SPA transitions; check whether SPA flips or retains initial Header state | Direct `/cart`: `سگ`, `گربه` → SPA `/account` (`sameDocument: true`): retained `سگ`, `گربه` (even though `/account` HTML/RSC has `0` roots!) → Reload `/account` (new document): flipped to `0` roots + fallback → SPA `/` (`sameDocument: true`): retained `0` roots + fallback. Reverse: Direct `/account` (`0` roots + fallback) → SPA `/cart` (`sameDocument: true`): **flipped back to `سگ`, `گربه`** because `/cart.rsc` carries prerendered `(main)` layout tree containing `سگ`, `گربه` | **Pass (divergence confirmed)** |
| 6c | Healthy bidirectional prerendered/dynamic + history | Isolated standalone (`passthrough`) | 1440×900 | Guest | `/cart` → SPA `/account` → SPA `/` → SPA `/cart` → Back ×2 → Forward ×2; `/shipping` → SPA `/` → Back → Forward | Direct, SPA, Back, Forward | Healthy Medusa (`98` raw, `2` roots) | All routes & transitions retain `سگ`, `گربه` with no fallback or route-specific hiding | All 12 steps retained `سگ`, `گربه` visible, `0` fallback, same `timeOrigin` across every SPA/Back/Forward transition | **Pass** |
| 7a | Category pagination limit (`>100` records) & orphan child | Isolated standalone (fresh `fetch-cache`) | 1440×900 | Guest | `/account` | Direct | Proxy mode `synthetic_over_100` (`105` total records, respects `limit=100` & `offset=0`; 3rd root `ریشه سوم` at index `100`, its child `فرزند یتیم` at index `99`; depth-1 & depth-2 children under `ریشه اول`) | Expect all `3` eligible roots (`ریشه اول`, `ریشه دوم`, `ریشه سوم`) in rank order, and `0` child categories promoted to top row | Proxy received `limit=100, offset=0` and returned `100` of `105` records. Server logged `raw_category_count: 100, root_category_count: 3`. Header rendered `ریشه اول`, **`فرزند یتیم` (promoted child!)**, `ریشه دوم`; **`ریشه سوم` (index `100`) was omitted**. Returned nested children (`زیرشاخه ۱-۱`, `زیرشاخه ۱-۱-۱`) remained reachable inside `ریشه اول` mega menu (`49` child links) | **Fail (defects reproduced)** |
| 7b | Incomplete parent data (`<100` records) | Isolated standalone (fresh `fetch-cache`) | 1440×900 | Guest | `/account` | Direct | Proxy mode `synthetic_orphan_under_100` (`4` records: `دسته الف` + child `زیرشاخه الف`, `دسته ب`, plus `فرزند بدون والد` with `parent_category_id: "missing-parent-999"`) | Expect only `دسته الف` and `دسته ب` in top row; orphaned child must not appear as a root | Server logged `raw_category_count: 4, root_category_count: 3`; Header promoted `فرزند بدون والد` into the top row (`دسته الف`, `فرزند بدون والد`, `دسته ب`); valid nested child `زیرشاخه الف` stayed in `دسته الف` mega menu | **Fail (defect reproduced)** |

### Observable evidence taxonomy and incident attribution

- **Responsive hiding (`<768px`)**: `[data-testid="nav-category-link"]` nodes remain in the DOM (`rootCount: 2`), parent `<div className="hidden ... md:flex">` computes to `display: none`, and `nav-categories-link` is absent (`0`).
- **Successful empty data (`200 []`)**: `nav-category-link` count is `0`, `nav-categories-link` is visible, HTML/DOM has no roots, and server logs `navbar_categories_upstream_request_succeeded` with `raw_category_count: 0, root_category_count: 0` (no `navbar_category_fallback_used`). Suppresses roots for up to `3600s` until the cache entry expires and revalidates.
- **Cold upstream failure (`503` without cache)**: `nav-category-link` count is `0`, `nav-categories-link` is visible, HTTP response remains `200`, and server logs `navbar_categories_upstream_request_started`, `navbar_categories_upstream_request_failed`, and `navbar_category_fallback_used`. Recovers on the very next request once upstream succeeds.
- **Expired populated cache + upstream failure (`503`)**: `nav-category-link` remains populated (`سگ`, `گربه`), `nav-categories-link` is absent, server logs `navbar_categories_upstream_request_started` + `navbar_categories_upstream_request_failed` without `navbar_category_fallback_used`, and the `84021`-byte `fetch-cache` entry persists on disk.
- **Prerendered vs request-rendered divergence**: Prerendered routes (`/cart`, `/shipping`, `/returned`) emit `x-nextjs-cache: HIT`, `x-nextjs-prerender: 1, 1`, and carry the build-time `(main)` layout in both HTML and `.rsc` payloads, whereas dynamic routes (`/account`, `/`) emit `cache-control: private, no-cache, no-store, max-age=0, must-revalidate` and read live `unstable_cache` state. Client SPA transitions preserve the current `(main)` layout state unless navigating to a prerendered route whose `.rsc` payload supplies a different `(main)` tree (observed when `/account` [empty] navigated to `/cart` [populated]).
- **Pagination & orphan promotion**: `listCategories()` stops at `limit: 100` (local catalog already has `98` records), and `getCategoryTree()` promotes any category whose `parent_category_id` is absent from `categoriesById` to a top-level root.
- **Original production incident attribution**: Remains **unverified**. Local checks establish mechanisms that can cause or mask missing/mismatched Header roots (cold `503`, cached `200 []`, prerendered vs dynamic skew, `<768px` breakpoint, `limit=100` truncation), but without captured production request-boundary evidence, none is proven as the original live incident cause.

### Updated follow-up tasks

- [ ] **P0 — Capture production failure telemetry at the request boundary.** Record source and destination URLs, viewport width, session state (guest vs signed-in), navigation mode (direct load, reload, SPA, Back/Forward), DOM `[data-testid="nav-category-link"]` vs `[data-testid="nav-categories-link"]` counts and computed `display`, response cache headers (`x-nextjs-cache`, `x-nextjs-prerender`, `cache-control`), and correlated server `navbar_categories_*` events without logging credentials or raw payloads. *Acceptance criteria:* A failing production report can be unambiguously classified into responsive hiding, `200 []`, cold `503` fallback, stale-on-error, or prerendered/dynamic skew from captured logs alone.
- [ ] **P1 — Prevent transient empty responses (`200 []`) from poisoning the 1-hour Data Cache.** Confirm with backend/catalog owners whether zero published roots is ever valid; if not, treat unexpected empty responses when a prior populated cache exists (or via an explicit upstream contract signal) without overwriting last-known-good roots for `3600s`. *Acceptance criteria:* Simulated `200 []` after a warm cache preserves last-known-good roots or recovers immediately without waiting `3600s`, while an intentionally empty catalog still renders the `nav-categories-link` fallback.
- [ ] **P1 — Paginate `listCategories` past 100 records and stop promoting orphaned children to roots.** Local catalog is already at `98/100` records. Paginate `GET /store/product-categories` (using `offset` + `limit` until all `count` records are fetched) and update `getCategoryTree()` so categories with a non-null `parent_category_id` (or `parent_category`) whose parent is missing are never promoted to top-level roots. *Acceptance criteria:* With `>100` synthetic categories and missing-parent children, every eligible top-level category appears once in rank order, zero child categories appear in `[data-testid="nav-category-link"]`, and nested children remain reachable in mega menus.
- [ ] **P1 — Complete automated standalone production browser regression coverage (including signed-in session).** Run the standalone `next start` matrix in CI/local test harness covering guest and OTP-authenticated sessions (with dedicated test-account cooldown isolation), prerendered vs request-rendered routes, `767px`/`768px`, cold `503`, `200 []`, and expired populated + `503`. *Acceptance criteria:* All guest and signed-in standalone journeys pass with assertions on ordered root text, computed visibility, fallback exclusivity, `timeOrigin` continuity, and HTML/RSC parity.

### Cleanup and environment state

- All temporary verification processes (loopback category proxies, edge proxies, and isolated standalone Next servers on ports `18xxx`/`19xxx`) were stopped and verified closed; existing local Medusa (`9000`) and `next dev` (`8000`) processes, `apps/storefront/.next`, and the local database remained intact.
- Only `1e` (standalone signed-in journey) was `Blocked` due to backend OTP request cooldown/rate-limiting (`OTP_REQUEST_COOLDOWN_SECONDS=120`, `OTP_MAX_REQUESTS_PER_PHONE=5`) on the shared `09123456789` test account after the `next dev` signed-in pass.

### Scenario 8 — Return to an inactive tab after category cache expiry

**Status: Pending browser verification.** Scenarios 4 and 5 exercise revalidation triggered by direct server requests. They do not cover a mounted Header in a background tab. The current Header receives its category tree as server-rendered props. There is no category refresh handler for focus or visibility changes, so expiry or returning to the tab alone is not expected to fetch fresh roots. A server request triggered later can revalidate the expired entry; that alone does not update the already mounted Header.

- [ ] **P1 — Verify category freshness on tab return.** In an isolated production runtime at 1440px, load Home with a populated Header, switch to another tab, and confirm the original tab is hidden. Let its category cache entry expire or simulate expiry in the isolated runtime, then change the proxy response to a distinguishable valid root list. Bring the original tab to the foreground without reload or navigation. Record the category links as the tab returns, any browser or server request caused by the return, and the links after the response. Confirm that the browser document stays the same. Repeat before expiry, with a delayed successful response, and with an upstream 503 followed by recovery.
- **Proposed acceptance:** The last usable roots stay visible while the tab resumes and while fresh data is requested. Returning to a tab with expired data triggers a background refresh, and the Header adopts the confirmed fresh result without a page reload or a temporary empty row. A failed refresh preserves usable roots. Returning before expiry does not trigger a category request.

### Implementation handoff — Refresh Header categories when an inactive tab returns

**Scope approval required before coding.** Implement this as a dedicated Header freshness change. The earlier frozen availability spec prohibits client refetch and requires approval for a client-side refresh owner or a cache-contract change. Approve a narrow exception for refreshing the public Header category snapshot after tab return. Preserve the existing shared layout, server-owned category service, responsive behavior, and route-wide cache and navigation policies.

**Product behavior.** Use stale-while-revalidate on return to a visible tab. Interpret the one-hour freshness window from the last successful category validation, including a snapshot supplied by the initial server render. Keep the last usable roots visible and interactive during refresh. Apply the fresh ordered tree when it succeeds. A temporary failure keeps the last usable tree visible. A catalog positively confirmed as intentionally empty may show the generic Categories link. Resolve the intentional-empty signal with the catalog owner before implementing that part of the policy.

#### Implementation tasks

- [ ] **Reproduce and record the baseline.** Run Scenario 8 on a current isolated production build. Observe the actual visibility transition and capture the browser and upstream request counts, Header roots, fallback visibility, and document identity. Use a changed upstream fixture so the check can distinguish old roots from new roots.
- [ ] **Define the server snapshot and refresh contract.** Review [the existing Navbar cache](../../apps/storefront/src/lib/data/navbar-categories.ts) and [the loader](../../apps/storefront/src/lib/data/navbar-category-loader.ts). Provide the Header with a serializable tree and a verifiable freshness deadline. Define a narrow server refresh entry point for this public data. It must distinguish confirmed fresh results from stale results and failed refreshes. An expired value returned by `unstable_cache` during background revalidation must never be treated as confirmation of freshness. Reuse the shared category service and tree mapping, coalesce concurrent refreshes where the server can do so, and preserve the last successful result on failure. Review the [OpenAPI document](../../apps/storefront/openapidoc.json) and the existing Store API contract before selecting the transport. Keep upstream origin, headers, and credentials server-only.
- [ ] **Add Header-scoped tab-return behavior.** Wire the initial snapshot through [Nav](../../apps/storefront/src/modules/layout/templates/nav/index.tsx) to the smallest client boundary around [CategoryNavigation](../../apps/storefront/src/modules/layout/templates/nav/category-navigation.tsx). Handle the hidden-to-visible transition and check the deadline before starting a refresh. Deduplicate requests in flight, ignore late results that would replace a newer snapshot, and clean up listeners on unmount. After failure, leave the snapshot eligible for a later tab return and apply a bounded retry cooldown. Keep updates within the Header. Preserve rank ordering, RTL, the desktop breakpoint, and the shared layout across reload-free navigation.
- [ ] **Verify and record the result.** Run the isolated production browser cases below and the existing `node --test apps/storefront/scripts/test-navbar-category-cache.mjs` check. Run storefront lint, a production build, and `git diff --check`. Record any blocked case in this report.

#### Acceptance criteria

| Case | Expected behavior |
|---|---|
| Return before the freshness deadline | Same ordered roots and browser document. Zero category refresh requests caused by the return. |
| Return after expiry, healthy API, changed catalog | The previous roots are immediately visible. One refresh starts on return. The Header adopts the updated root labels, links, and order once the fresh response arrives. No empty row or generic fallback appears during the request. |
| Return after expiry, slow response or rapid repeated tab switches | Previous roots remain usable. One request is in flight per mounted Header. An older response cannot overwrite a newer snapshot. A successful response advances the deadline. |
| Return after expiry, HTTP 503 or offline | Previous roots remain visible. Failure leaves the previous freshness deadline intact. A later eligible return after connectivity or service recovery refreshes the Header without a reload. |
| Empty upstream response | A transient or unclassified empty response preserves existing usable roots. A confirmed intentionally empty catalog renders the generic Categories link. |
| Home, request-rendered Account, and prerendered Cart | Run both direct-entry and same-document SPA variants. An older prerendered snapshot cannot overwrite a more recently validated Header snapshot. Keep the current responsive Header behavior at 768px and 767px. |


## Implementation and verification — 2026-12-13

Implemented the authorized Header-scoped tab-return freshness exception, empty-response warm-cache protection, >100-record category pagination, non-orphan root building, and scoped DOM/server diagnostics while preserving the shared `(main)` layout, `navbar-categories-v1` 1-hour server cache, shared Axios/API client, RTL, `md` desktop breakpoint, and `LocalizedClientLink` prefetch policy.

### Completed tasks

- [x] **Baseline Scenario 8 reproduced on an isolated production build** before source edits.
- [x] **Serializable snapshot & server refresh contract implemented** (`navbar-category-snapshot.ts`, `navbar-category-loader.ts`, `navbar-categories.ts`, `categoryService.refreshNavbar`, and `GET /api/app/navigation/categories`).
- [x] **Header-scoped tab-return refresh implemented** (`use-navbar-category-refresh.ts`, `category-navigation.tsx`, `nav/index.tsx`) with single-flight deduplication, late/stale response rejection, bounded 15s failure retry cooldown, and SPA prerender overwrite protection.
- [x] **Unclassified empty (`200 []`) protection implemented** with explicit documentation of the Medusa Store API contract limitation.
- [x] **Header category completeness fixed** via `offset`/`limit` pagination past 100 records and non-orphan Header tree filtering (`buildNavbarCategoryTreeWithStats`), leaving non-Header `getCategoryTree` callers unchanged.
- [x] **Scoped DOM + server diagnostics added** (`data-navbar-cat-*` attributes, `X-Navbar-Category-Request-Id` / `X-Navbar-Category-Status` headers, and structured server logs without credentials, raw payloads, or personal data).
- [x] **Unit tests, TypeScript check, ESLint, production build, and isolated browser regression matrix verified**.

### Baseline Scenario 8 capture (pre-change)

Executed against an isolated `next build` + `next start` standalone instance of baseline `4cfd3f1` at `1440×900` using Chrome `--headless=new` with real tab-activation transitions (`hidden` → `visible`), aged `fetch-cache` (`-3720s`), and a loopback category proxy switched to an alternate valid 2-root catalog (`دسته جایگزین ۱`, `دسته جایگزین ۲`):

- Initial Home load (`timeOrigin: 1797185295690.7`): `visibilityState: "visible"`, visible roots `سگ` (`/categories/dog`) and `گربه` (`/categories/cat`), `fallbackCount: 0`.
- After activating a second tab: `visibilityState: "hidden"`, `visibilitychange` recorded `["hidden"]`.
- After aging `fetch-cache`, restarting the isolated server, switching the proxy to `alt`, and returning to Tab 1 without reload or navigation: `visibilityState: "visible"`, `visibilitychange` recorded `["hidden", "visible"]`, `sameDocument: true` (`timeOrigin: 1797185295690.7`), `browserRequestsDuringReturn: []` (0), `upstreamRequestsDuringReturn: []` (0), and the Header continued displaying stale `سگ` and `گربه`.
- A subsequent direct `/account` probe triggered background revalidation (`navbar_categories_upstream_request_started` → `navbar_categories_upstream_request_succeeded`, `raw_category_count: 2, root_category_count: 2`): probe #1 served stale `سگ`/`گربه`, and probe #2 rendered `دسته جایگزین ۱`.

### Summary of implemented changes

- **Snapshot contract & pure state machine** ([`navbar-category-snapshot.ts`](../../apps/storefront/src/lib/data/navbar-category-snapshot.ts)): Defines `NavbarCategory`, `NavbarCategorySnapshot` (with `validatedAtMs`, `expiresAtMs`, `state`, `serverCacheState`, `renderMode`, `requestId`), `NavbarCategoryRefreshResponse`, runtime shape validators, `shouldStartTabReturnRefresh` (15s retry cooldown), `reconcileNavbarSnapshot` (blocks older prerendered snapshots or transient fallbacks from overwriting newer validated data during SPA navigation), and `applyNavbarRefreshResponse` (rejects invalid/expired/older payloads while keeping existing roots and deadline intact).
- **Paginated server loader & coalesced refresh controller** ([`navbar-category-loader.ts`](../../apps/storefront/src/lib/data/navbar-category-loader.ts), [`navbar-categories.ts`](../../apps/storefront/src/lib/data/navbar-categories.ts), [`route.ts`](../../apps/storefront/src/app/api/app/navigation/categories/route.ts), [`categories.ts`](../../apps/storefront/src/lib/api/services/categories.ts)):
  - `fetchAllNavbarCategories` loops `GET /store/product-categories` with `limit: 100` and incrementing `offset` until `count` (or short page) is reached (capped at 50 safety pages).
  - `createNavbarCategoryController` coalesces concurrent upstream loads (`inFlightLoad` + 2s `recentCoalesceWindowMs`), preserves `unstable_cache` (`navbar-categories-v1` key and tag, `revalidate: 3600`), detects stale entries (`now >= expiresAtMs`) so stale cache values served by `unstable_cache` are never reported as fresh or allowed to advance deadlines, invalidates the cache tag after an upstream tab-return refresh succeeds, and logs only safe metadata (`request_id`, `trigger`, `page_count`, `raw_category_count`, `root_category_count`, `excluded_orphan_count`, numeric `status_code`, `error_kind`).
  - `GET /api/app/navigation/categories` (`force-dynamic`, `Cache-Control: private, no-store`) exposes the public Header refresh contract via `categoryService.refreshNavbar`.
- **Non-orphan tree completeness** ([`category-navigation.ts`](../../apps/storefront/src/lib/util/category-navigation.ts)): Fixes shallow-stub-before-full-node merging in `collectCategoryGraph`, deduplicates attached children, shares `sortCategoryTree`, and adds `buildNavbarCategoryTreeWithStats` (`excludeOrphans: true`) so nodes with a `parent_category_id` or `parent_category.id` whose parent is absent or cyclic are excluded from top-level Header links (`getCategoryTree` retains `excludeOrphans: false` by default for non-Header callers).
- **Header client boundary** ([`use-navbar-category-refresh.ts`](../../apps/storefront/src/modules/layout/templates/nav/use-navbar-category-refresh.ts), [`category-navigation.tsx`](../../apps/storefront/src/modules/layout/templates/nav/category-navigation.tsx), [`nav/index.tsx`](../../apps/storefront/src/modules/layout/templates/nav/index.tsx)): Subscribes to `document` `visibilitychange`, refreshes only on `hidden -> visible` past `expiresAtMs` when online and outside the 15s cooldown, deduplicates in-flight requests via `AbortController`, ignores superseded/unmounted completions, and renders non-intrusive `data-navbar-cat-*` diagnostic attributes.

### Empty-response contract limitation & protection

- **Verified Medusa contract** (`@medusajs/medusa@2.16.0` `dist/api/store/product-categories/{route,validators,query-config,helpers}.js` and live `GET /store/product-categories`): Returns `{ product_categories, count, offset, limit }` with middleware filters `{ is_active: true, is_internal: false }`, and provides **no HTTP header, status code, or response field** distinguishing an intentionally empty published catalog from a transient/unclassified empty response (`200 { product_categories: [], count: 0 }`). `apps/storefront/openapidoc.json` omits request/response schemas for this core route.
- **Implemented policy**: Empty upstream results are never inferred as intentional from HTTP 200 alone. The default classifier returns `"unclassified_empty"`, emits `navbar_categories_upstream_empty_unclassified`, and throws `UnclassifiedEmptyNavbarCategoriesError` inside the `unstable_cache` loader so:
  - **Warm cache** retains its last usable roots on disk and in the mounted Header (with bounded retry cooldown) instead of overwriting the 1-hour cache with `[]`.
  - **Cold cache** falls back to the generic `nav-categories-link` (`/categories`) without caching `[]` for 3600s, allowing immediate recovery on the next request once upstream returns categories.
  - An explicit `"authoritative_empty"` classification seam (`classifyEmpty`) is implemented and unit-tested for future backend contract support.

### Production incident capture runbook (attribution remains open)

Because no captured production request-boundary failure exists yet, **original production incident attribution remains unverified and open**. On the next production report, capture the following non-sensitive telemetry together:

1. **Browser DOM & navigation context** (from the rendered `[data-navbar-cat-state]` element in `<nav>`):
   - Source/destination URLs, navigation mode (direct load, reload, SPA, Back/Forward), viewport width, guest vs signed-in session, `nav-category-link` vs `nav-categories-link` counts, and computed `display` of the `md:flex` category wrapper.
   - Diagnostic attributes: `data-navbar-cat-state` (`populated` | `authoritative_empty` | `unclassified_empty` | `cold_fallback`), `data-navbar-cat-render-mode` (`build_prerender` | `runtime_server`), `data-navbar-cat-cache-state` (`fresh` | `stale` | `cold_fallback` | `unclassified_empty`), `data-navbar-cat-validated-at`, `data-navbar-cat-expires-at`, `data-navbar-cat-refresh-outcome`, `data-navbar-cat-request-id`, and `data-navbar-cat-refresh-request-id`.
2. **HTTP response headers**:
   - Document / `.rsc` headers: `x-nextjs-cache`, `x-nextjs-prerender`, `cache-control`.
   - Tab-return refresh headers (`GET /api/app/navigation/categories`): HTTP status (`200`/`503`), `X-Navbar-Category-Status`, and `X-Navbar-Category-Request-Id`.
3. **Correlated server JSON logs** (matched by `request_id`, zero credentials/raw payloads/PII):
   - `navbar_categories_upstream_request_started`, `navbar_categories_upstream_request_succeeded` (`page_count`, `raw_category_count`, `root_category_count`, `excluded_orphan_count`), `navbar_categories_upstream_empty_unclassified`, `navbar_categories_upstream_request_failed` (`status_code`, `error_kind`), `navbar_categories_stale_served`, `navbar_category_fallback_used`, and `navbar_categories_refresh_completed`.

### Isolated production browser regression matrix (post-implementation)

Executed on an isolated standalone `next build` + `node server.js` (`Next.js 15.5.20`) with a loopback proxy intercepting only server-side `GET /store/product-categories`, Chrome `--headless=new` via raw CDP (`/json/new` + `/json/activate` for genuine `hidden -> visible` transitions), and real wall-clock cache boundary aging (leaving `apps/storefront/.next`, `:8000` dev server, `:9000` Medusa, and local DB untouched):

| # | Scenario | Observed result | Status |
|---|---|---|---|
| 1a | Tab return before expiry | `0` browser refresh requests, `0` upstream requests; `سگ`, `گربه` retained on same document (`timeOrigin` unchanged). | **Pass** |
| 1b | Tab return after expiry with changed catalog | Old roots remained visible (`0` fallback); `1` refresh request (`request_id: navcat_42c829af` correlated in server log); Header updated in place (`applied_fresh`, same `timeOrigin`) to `دسته جایگزین ۱`, `دسته جایگزین ۲` and advanced `expiresAtMs`. | **Pass** |
| 2 | Slow response (`1200ms`) + 3 rapid tab switches | Old roots `سگ`, `گربه` stayed visible and usable; `1` request in flight; fresh snapshot `دسته آهسته ۱`, `دسته آهسته ۲` won; subsequent return made `0` requests. | **Pass** |
| 3 | HTTP 503 during tab return → cooldown → recovery | Old roots and original `expiresAtMs` preserved (`refresh_failed_preserved`); immediate return within 15s cooldown made `0` requests; after recovery + cooldown, tab return adopted `دسته جایگزین ۱`, `دسته جایگزین ۲` without reload. | **Pass** |
| 4 | Offline (`Network.emulateNetworkConditions`) during tab return → recovery | Old roots and deadline preserved (`refresh_failed_preserved`); after reconnecting + cooldown, tab return updated Header without reload. | **Pass** |
| 5 | Cold `503` → immediate recovery | `/account` returned HTTP 200, `0` roots, visible `nav-categories-link` (`cold_fallback`); next request after proxy restore immediately rendered `سگ`, `گربه`. | **Pass** |
| 6 | Expired populated cache + `503` | Two direct `/account` requests returned HTTP 200 with `سگ`, `گربه` (`cacheState: "stale"`, `0` fallback); cache file preserved on disk. | **Pass** |
| 7 | Unclassified empty (`200 []`) cold & warm | Cold `200 []` rendered fallback (`unclassified_empty`) and recovered immediately on next healthy request (no 3600s poisoning). Warm expired `200 []` preserved `سگ`, `گربه` (`unclassified_empty_preserved`) and recovered on tab return after cooldown. | **Pass** |
| 8 | Direct, reload, bidirectional SPA, Back/Forward, HTML/RSC parity across `/`, `/account`, `/cart` + prerender overwrite guard | `/cart` served `x-nextjs-cache: HIT`, `x-nextjs-prerender: 1, 1`, `renderMode: "build_prerender"` in HTML & `.rsc`; `/` and `/account` served `private, no-cache, no-store...`, `renderMode: "runtime_server"`. Bidirectional SPA + Back ×2 + Forward ×2 + reloads retained roots and `timeOrigin`. Navigating from refreshed Home (`T2`) to prerendered `/cart` retained `دسته جایگزین ۱`, `دسته جایگزین ۲` instead of reverting to build-time `سگ`/`گربه`. | **Pass** |
| 9 | Responsive `768px` / `767px` / `390px` + mega menu | `768px`: `display: flex`, both roots visible, hover/focus opened mega menu (`aria-expanded="true"`, `45` links). `767px` and `390px`: wrapper `display: none`, roots hidden, `0` fallback. | **Pass** |
| 10 | Signed-in standalone session (`09123456789`) | Authenticated via `/api/commerce/store/auth/otp/request` (`200`) and `/api/app/auth/otp/verify` (`200`) on `localhost` standalone edge proxy; `/account/profile` (`hasGuestAccountLink: false`, `hasSignedInTrigger: true`) → SPA `/` → SPA `/cart` preserved `سگ`, `گربه` and `timeOrigin`; post-expiry tab-return refresh while signed in updated Header in place (`applied_fresh`, `sameDoc: true`) to `دسته جایگزین ۱`, `دسته جایگزین ۲`. | **Pass** |
| 11 | Completeness (`>100` records, omitted parent, `<100` orphan) | 105-record fixture fetched 2 pages (`offset=0`, `offset=100`) and rendered `["ریشه اول", "ریشه دوم", "ریشه سوم"]` with `فرزند یتیم` in `ریشه سوم` mega menu and depth-1/depth-2 links in `ریشه اول`. Omitted-parent page-1 fixture rendered `["ریشه اول", "ریشه دوم"]` (0 promoted children). `<100` orphan fixture (`missing-parent-999`) rendered `["دسته الف", "دسته ب"]` with `زیرشاخه الف` in `دسته الف` mega menu. | **Pass** |

### Checks

- `node --test apps/storefront/scripts/test-navbar-category-cache.mjs` — `12/12` passed.
- `pnpm --filter @petshop/storefront exec tsc --noEmit` — passed (`0` errors).
- `pnpm --filter @petshop/storefront lint` — passed (`0` errors, 6 pre-existing unrelated warnings).
- `pnpm --filter @petshop/storefront build` — passed (`next build`, `21/21` static/dynamic routes compiled cleanly).
- `git diff --check` — passed (no whitespace errors).

### Independent code review and production-mode tab-return verification

**Browser result: Pass for the mounted Header.** Ran the existing local Next.js 15.5.20 standalone production artifact (`BUILD_ID fT06q2YktZCFLpqynIOrO`) from an isolated copy using a loopback category proxy. Used Chrome CDP tab activation and observed actual `hidden → visible` events on Home at 1440 × 900. Advanced the isolated server and browser clocks by 3,720 seconds to simulate expiry. A return before expiry made zero browser refresh requests. A return after expiry made one browser refresh request and one upstream category request. During the delayed response, both original root links remained visible and the fallback stayed absent. The Header then showed the replacement root, reported `applied_fresh`, and retained the same browser document. This run reused the existing production artifact and did not rerun the full signed-in or navigation matrix.

- [x] **P1 — Persist a successful tab refresh before retiring the previous server snapshot.** In [the refresh controller](../../apps/storefront/src/lib/data/navbar-category-loader.ts#L613), the direct upstream branch returns a fresh snapshot and invalidates the cache tag through [the server adapter](../../apps/storefront/src/lib/data/navbar-categories.ts#L51). That branch keeps the successful entry in process memory and does not commit it through the shared Next Data Cache. The SSR availability path reads the invalidated cache and ignores the in-memory success. **Reproduced:** After Home successfully applied the replacement root through this branch, switch the category API to 503 and open `/account` directly. The page returns HTTP 200 with zero root links and `cold_fallback`, even though the same server just validated a usable tree. Accept when a successful refresh is available to subsequent server renders, including during an immediate upstream failure, and the previous usable snapshot remains available until its replacement has been committed.
- [x] **P2 — Reject incomplete pagination at the safety cap.** [The pagination loop](../../apps/storefront/src/lib/data/navbar-category-loader.ts#L152) only throws after hitting the cap if the API provided a usable `count`. When count is absent and every page is full, it returns the accumulated prefix as a successful complete catalog. Reproduced with the helper limited to two full pages and no count. Accept when a full final allowed page without evidence of completion cannot replace a usable snapshot. A confirmed last page should still succeed.
- [x] **P2 — Correlate failure responses with their upstream attempts.** [The upstream loader](../../apps/storefront/src/lib/data/navbar-category-loader.ts#L349) logs the attempt request ID and then throws a sanitized error without that ID. Availability and refresh catches generate a different ID for the fallback or response. The production-mode 503 follow-up reproduced different IDs for the failed upstream call and the resulting Header fallback. Accept when the mounted Header or refresh response exposes a diagnostic ID that links to its upstream failure, including when several requests share one load. Keep the error payload sanitized.
- [x] **P2 — Preserve non-Header tree semantics while tightening Header parent handling.** [The shared tree builder](../../apps/storefront/src/lib/util/category-navigation.ts#L106) now honors `parent_category.id` when `parent_category_id` is absent, even with default options. The previous default only used `parent_category_id` or nested membership. A fixture with a parent and a separate child carrying only `parent_category.id` now returns one root instead of two. Home and category views call the default helper. Verify and preserve their intended behavior, and scope the stricter Header rule if the other callers rely on the previous interpretation.

**Independent checks:** Focused cache tests passed (12/12). Storefront TypeScript validation and `git diff --check` passed. No source or test files changed during this review.

### Review findings resolution and isolated production-mode verification — 2026-12-13

Resolved all four findings from the independent code review while preserving the 1-hour freshness contract, Header visibility on tab return, last-known-good behavior on temporary failures, rank order, nested links, RTL, and `md` desktop breakpoint.

#### Resolutions

1. **P1 — Atomic snapshot persistence without pre-commit invalidation** ([`navbar-category-loader.ts`](../../apps/storefront/src/lib/data/navbar-category-loader.ts), [`navbar-categories.ts`](../../apps/storefront/src/lib/data/navbar-categories.ts), [`server-client-boundaries.md`](../../apps/storefront/docs/platform/server-client-boundaries.md)):
   - Removed `revalidateTag` from `refreshNavbarCategories` / `refresh()` so a direct upstream tab-return refresh never evicts the existing Next `fetch-cache` entry before a replacement is persisted.
   - Added `createFileNavbarCategorySnapshotStore` targeting `.next/cache/fetch-cache/navbar-categories-v1.snapshot.json` (temp-file write + atomic `rename`, non-downgrading on `validatedAtMs`, validated via `isValidCachedNavbarCategoryEntry`, and serialized via an internal write queue).
   - `executeLoad()` awaits `commitConfirmedEntry(entry)` before returning; `getAvailability()` reconciles `loadCached()` with `recentConfirmed` and the durable file store (`pickPreferredEntry`), and `loadForCache()` promotes fresh `tab_return_refresh` snapshots without re-hitting upstream. Failed writes emit `navbar_categories_snapshot_persist_failed` (`error_kind: "storage_error"`) without leaking file paths or overwriting the prior usable snapshot.
2. **P2 — Strict completion check at the pagination safety cap** ([`navbar-category-loader.ts`](../../apps/storefront/src/lib/data/navbar-category-loader.ts)):
   - `fetchAllNavbarCategories` now tracks `reachedConfirmedEnd` and throws `IncompleteNavbarCategoryPaginationError` (`error_kind: "incomplete_pagination"`) whenever `maxPages` is exhausted without a confirmed completion signal (`offset >= count`, a short page `pageItems.length < effectiveLimit`, or an empty page). Confirmed full or short final pages at the cap still succeed.
3. **P2 — Upstream attempt ID correlation across sanitized failures** ([`navbar-category-loader.ts`](../../apps/storefront/src/lib/data/navbar-category-loader.ts)):
   - Exported `UpstreamNavbarCategoriesError` and updated `UnclassifiedEmptyNavbarCategoriesError` to carry only a regex-validated `requestId` (`^[a-zA-Z0-9_-]{1,64}$`) extracted via `getNavbarCategoryErrorRequestId`, keeping raw Axios/upstream payloads, credentials, and messages out of logs and Next diagnostics.
   - `getAvailability()` and both `refresh()` error paths reuse the originating attempt `requestId` for `navbar_category_fallback_used`, `navbar_categories_refresh_completed`, `snapshot.requestId`, `body.requestId`, and `X-Navbar-Category-Request-Id`, including across coalesced concurrent callers.
4. **P2 — Scoped `parent_category.id` handling for Header only** ([`category-navigation.ts`](../../apps/storefront/src/lib/util/category-navigation.ts)):
   - Added `useParentCategoryObject?: boolean` (default `false`) to `CategoryTreeOptions` and `collectCategoryGraph`. Default `getCategoryTree` callers (Home and category views) retain their prior behavior where a separate node carrying only `parent_category.id` remains a root; `buildNavbarCategoryTreeWithStats` sets `{ excludeOrphans: true, useParentCategoryObject: true }`, and `toNavbarCategory` normalizes `parent_category_id` from `parent_category.id` when needed.

#### Isolated production build & browser test setup

- **Build:** Built an isolated copy of the working tree in `/tmp/petshop-isolated-verify/workspace/apps/storefront` (`NODE_ENV=production MEDUSA_INTERNAL_URL=http://127.0.0.1:9000 ./node_modules/.bin/next build`, Next.js `15.5.20`, `BUILD_ID: T1TcPIOwSaaY5ZnWFGwfc`, `21/21` routes compiled), leaving `apps/storefront/.next`, `:8000` dev server, `:9000` Medusa, and local DB untouched.
- **Runtime & proxies:** Ran the standalone artifact (`node server.js` on `127.0.0.1:18200`) behind an edge loopback proxy (`127.0.0.1:18202`) and a category proxy (`127.0.0.1:18201`) intercepting only server-side `GET /store/product-categories` (modes `passthrough`, `delayed_alt` with `1000ms` delay returning `دسته تازه ۱` and `دسته تازه ۲`, and `503`).
- **Controlled clock & tab control:** Simulated expiry without modifying source files by preloading a `Date` offset (`clock-preload.cjs` reading `/tmp/petshop-isolated-verify/clock-offset.txt`) into the isolated `node server.js` process and applying matching `window.__clockOffsetMs` in Chrome (`--headless=new` at `1440×900`). Tab switches used CDP `Target.activateTarget` between Tab 1 and a blank Tab 2, verified with real `visibilitychange` (`hidden` ↔ `visible`) events.

#### Observed browser verification results (Scenarios 1–5)

| # | Scenario | Observed result | Status |
|---|---|---|---|
| 1 | Return before expiry (`1440×900`) | Initial Home (`timeOrigin: 1797187724628.3`, `requestId: navcat_3e59b59d`) rendered `سگ`, `گربه` (`0` fallback). Tab switch `hidden -> visible` triggered `0` browser refresh requests, `0` upstream requests, `0` fallback, and kept `timeOrigin: 1797187724628.3`. | **Pass** |
| 2 | Delayed fresh refresh after expiry (`+3,720s`) | Tab return (`hidden -> visible`) started `1` `/api/app/navigation/categories` request (`navcat_83c66353`). Mid-flight during the `1000ms` proxy delay, `سگ` and `گربه` remained visible (`fallbackCount: 0`). After HTTP `200` (`X-Navbar-Category-Status: fresh`), Header adopted `دسته تازه ۱`, `دسته تازه ۲` in place (`sameDocument: true`, `refreshOutcome: "applied_fresh"`, `0` fallback) and persisted `.next/cache/fetch-cache/navbar-categories-v1.snapshot.json`. | **Pass** |
| 3 | Immediate `503` + direct `/account` (P1 regression check) | Switched category proxy to `503` immediately after Scenario 2 with zero further healthy upstream calls. Direct HTTP `GET /account` and a fresh `1440×900` Chrome tab returned HTTP `200`, `state: "populated"`, `cacheState: "fresh"`, `requestId: "navcat_83c66353"`, ordered roots `["دسته تازه ۱", "دسته تازه ۲"]`, and `0` fallback in both raw server HTML and hydrated DOM (`0` `/api/app/navigation/categories` browser requests, `0` upstream calls, `0` `navbar_category_fallback_used` events). | **Pass** |
| 4 | Keep `503`, restart standalone reusing cache, direct `/account` | Stopped and restarted only the isolated `node server.js` reusing `.next/cache` and `clock-offset.txt` (`3720000`). Direct HTTP `GET /account` and a fresh `1440×900` Chrome tab returned HTTP `200`, `state: "populated"`, `cacheState: "fresh"`, `requestId: "navcat_83c66353"`, ordered roots `["دسته تازه ۱", "دسته تازه ۲"]`, and `0` fallback in both server HTML and hydrated DOM. **Read vs revalidation:** `0` upstream category calls and `0` upstream events occurred — the restarted process served directly from the saved cache/snapshot (`validatedAtMs: 1797191477215`) without attempting upstream revalidation. | **Pass** |
| 5 | `503` on tab return → cooldown → recovery (`+7,440s` then `+20s`) | On tab return under `503`, `1` refresh request returned HTTP `503` (`X-Navbar-Category-Status: upstream_failure`, `X-Navbar-Category-Request-Id: navcat_3ef533de`), matching `data-navbar-cat-refresh-request-id="navcat_3ef533de"` and server logs (`navbar_categories_upstream_request_started`, `navbar_categories_upstream_request_failed`, `navbar_categories_refresh_completed` all `request_id: "navcat_3ef533de"`). Roots `دسته تازه ۱`, `دسته تازه ۲` and `expiresAt: "1797195077215"` remained intact (`refreshOutcome: "refresh_failed_preserved"`, `0` fallback). After restoring `passthrough` and advancing `+20s` past the 15s cooldown, tab return ran `1` refresh (`200`, `navcat_db873eac`) and restored `سگ`, `گربه` on the same document (`applied_fresh`, `0` fallback). | **Pass** |

#### Validation and remaining blockers

- **Focused Header cache tests:** `node --test apps/storefront/scripts/test-navbar-category-cache.mjs` — `16/16` passed (covering P1 persistence/restart/write-failure preservation, P2 pagination cap rejection & confirmed-last-page acceptance, P2 single & coalesced failure correlation, and P2 default vs Header `parent_category.id` and cross-page parent behavior).
- **TypeScript validation:** `pnpm --filter @petshop/storefront exec tsc --noEmit` — passed (`0` errors).
- **ESLint:** `pnpm --filter @petshop/storefront lint` — passed (`0` errors, 6 pre-existing unrelated warnings).
- **Production build:** Isolated `next build` (`NODE_ENV=production`) — passed (`21/21` routes compiled cleanly); root `apps/storefront/.next` kept intact for the running `:8000` dev server.
- **Whitespace check:** `git diff --check` — passed.
- **Remaining blockers / open items:** Original live production incident attribution remains open until production request-boundary logs are captured per the runbook above; signed-in standalone OTP verification was not part of this 5-scenario rerun. Temporary isolated verification processes and `/tmp/petshop-isolated-verify` were removed after verification.

### Final independent review and same-cache restart

Built the current working tree in an isolated directory and ran Next.js 15.5.20 in production mode with `next start` (build `tNYMGeh4cnrhW_rwNu4No`). Chrome CDP produced real hidden-to-visible transitions at 1440 × 900. Expiry was simulated by advancing the isolated server and browser clocks by 3,720 seconds.

| Check | Independent result |
|---|---|
| Home, return before expiry | Both original root links remained visible, zero Header refresh requests, no fallback, same document. |
| Home, return after expiry with a delayed replacement | One browser refresh and one upstream category request. Original roots remained visible during the response. The replacement root appeared in the same document without fallback, with outcome `applied_fresh`. The snapshot file contained the same validation ID as the response. |
| Immediate upstream 503, direct Account load | HTTP 200 with the replacement root and no fallback in server HTML and hydrated DOM. The saved validation ID matched. No upstream category request was necessary. |
| Same sustained 503, server restart with the same cache, direct Account load | HTTP 200 with the same replacement root and validation ID in server HTML and hydrated DOM. No fallback or upstream category request. |

The browser rerun confirms the original P1 correction when the snapshot write succeeds. Two additional issues were independently reproduced at the storage/controller boundary:

- [x] **P2 — Account for a failed durable commit in the refresh outcome.** [The controller](../../apps/storefront/src/lib/data/navbar-category-loader.ts#L462) updates its in-process result before writing the snapshot, logs a storage failure, and still allows the refresh to return `fresh`. A focused reproduction made the snapshot store reject its write. The refresh returned the new root as fresh, but a new controller with the same durable store and unavailable upstream read the old root. If no usable disk entry exists, the restart path can fall back. Preserve the previous usable snapshot and explicitly distinguish an upstream-validated result whose persistence failed from one confirmed durable. Cover refresh, write failure, restart with the same cache, and unavailable upstream in the same regression.
- [x] **P2 — Prevent cross-writer regression of the saved validation timestamp.** [The file store](../../apps/storefront/src/lib/data/navbar-category-loader.ts#L346) checks the existing timestamp before an atomic rename. The per-controller queue only serializes writes from one controller. Two independent writers sharing the same file can both pass the comparison and publish in reverse order. A focused concurrent write using a larger older entry and a smaller newer entry reproduced the older request ID on disk after both writes finished. Scope the storage to an enforced single writer or protect the compare-and-publish operation across writers. Add a regression asserting the newer validation survives reverse completion order.

**Checks:** Fresh production build passed, including 21/21 generated pages. The 16 focused tests, TypeScript validation, and `git diff --check` passed. No source or test files changed during this review. The original live incident attribution remains open.

### Durable persistence outcome and cross-writer concurrency fixes — 2026-12-13

Resolved both remaining Header category snapshot issues identified in “Final independent review and same-cache restart” without adding dependencies, modifying non-Header callers, or touching production infrastructure.

#### Implemented fixes

1. **Explicit distinction between upstream validation and durable snapshot persistence** ([`navbar-category-snapshot.ts`](../../apps/storefront/src/lib/data/navbar-category-snapshot.ts), [`navbar-category-loader.ts`](../../apps/storefront/src/lib/data/navbar-category-loader.ts), [`use-navbar-category-refresh.ts`](../../apps/storefront/src/modules/layout/templates/nav/use-navbar-category-refresh.ts)):
   - Added `"persistence_failure"` to `NavbarCategoryRefreshResponse` and `"persistence_failed_preserved"` / `"persistence_failed_cold"` to `NavbarRefreshOutcome`.
   - `executeLoad()` emits `navbar_categories_upstream_request_succeeded` once upstream categories are validated, then awaits `commitConfirmedEntry(entry, trigger)` before reporting success.
   - When a durable `snapshotStore` is configured, `commitConfirmedEntry` never updates `hasSeenUsableCache` or `recentConfirmed` until `snapshotStore.write(entry)` succeeds. If the write rejects, it emits sanitized `navbar_categories_snapshot_persist_failed` (`request_id`, `trigger`, `error_kind: "storage_error"`) and throws `SnapshotPersistenceNavbarCategoriesError(requestId)`.
   - Both `refresh()` and coalesced `inFlightLoad` callers map `SnapshotPersistenceNavbarCategoriesError` to HTTP `503` with `status: "persistence_failure"`, `snapshot: null`, `X-Navbar-Category-Status: persistence_failure`, `X-Navbar-Category-Request-Id`, and `navbar_categories_refresh_completed` (`outcome: "persistence_failure"`).
   - `getAvailability()` recovers the previous durable snapshot when present (never leaking an unpersisted memory-only result) and falls back to `cold_fallback` (`reason: "snapshot_persistence_failure_without_usable_cache"`) when no prior durable snapshot exists.
   - `useNavbarCategoryRefresh` inspects `ApiError.details` on 503 responses with `isValidNavbarCategoryRefreshResponse`, preserving the mounted Header's existing roots, `validatedAtMs`, and `expiresAtMs` (`persistence_failed_preserved` / `persistence_failed_cold`) while applying the bounded 15s retry cooldown so subsequent eligible tab returns can retry.

2. **Cross-writer compare-and-publish locking** ([`navbar-category-loader.ts`](../../apps/storefront/src/lib/data/navbar-category-loader.ts), [`server-client-boundaries.md`](../../apps/storefront/docs/platform/server-client-boundaries.md)):
   - `createFileNavbarCategorySnapshotStore` now protects compare-and-publish across independent writers sharing the same `.next/cache/fetch-cache/navbar-categories-v1.snapshot.json` path using an exclusive sibling lockfile (`navbar-categories-v1.snapshot.json.lock` created via `open(..., "wx")` / `O_CREAT | O_EXCL`) carrying `{ token, pid, hostname, acquiredAtMs }`.
   - Inside the lock: reads the current snapshot, skips downgrading when `existing.validatedAtMs > entry.validatedAtMs` (or equal timestamp with populated existing vs empty incoming), writes JSON to a unique temp file (`<file>.<pid>.<uuid>.tmp`), and atomically `rename`s over the target file before releasing the lock via token verification.
   - `read()` remains lock-free and never observes partial JSON because replacement only occurs via same-directory atomic `rename`.
   - **Supported storage & concurrency guarantees (Header snapshots only):**
     - Supports single-host POSIX local filesystems (same host/kernel `O_CREAT | O_EXCL` and atomic same-directory `rename`) with multiple controllers or processes sharing the cache path. Multi-host/NFS setups without atomic `O_EXCL` semantics are outside this local file-store contract and require an external shared lock/store.
     - Bounded contention timeout (`DEFAULT_SNAPSHOT_LOCK_TIMEOUT_MS = 2000`, using monotonic `performance.now()` so simulated wall-clock shifts do not distort timeouts), immediate fail-fast on non-`EEXIST` filesystem errors (`EACCES`, `EROFS`), temp-file cleanup on write/rename failure, and stale-lock reclamation (`DEFAULT_SNAPSHOT_STALE_LOCK_MS = 10000`, dead local PID via `process.kill(pid, 0)` `ESRCH`, or corrupt/partial lock metadata after `min(staleLockMs, 250)` ms).

#### Isolated production-mode browser verification (Scenarios 1–5)

Built an isolated copy of the updated working tree in `/tmp/petshop-isolated-verify-navcat` (`NODE_ENV=production MEDUSA_INTERNAL_URL=http://127.0.0.1:9000 next build`, `21/21` routes compiled cleanly) and ran `node server.js` against a clean runtime `.next/cache`, a loopback category proxy intercepting only server-side `GET /store/product-categories`, and Chrome `--headless=new` via CDP (`1440×900`) with genuine `hidden -> visible` tab activation. Expiry was simulated without modifying source files by preloading a `Date` offset (`clock-preload.cjs` reading `clock-offset.txt`) in the isolated `node server.js` process and applying matching `window.__clockOffsetMs` in Chrome. Persistence failure in Scenario 5 was injected by setting `chmod 0555` on the isolated `.next/cache/fetch-cache` directory while keeping the previously committed snapshot readable.

| # | Scenario | Observed production browser result | Status |
|---|---|---|---|
| 1 | Home, return before expiry (`1440×900`) | Initial Home (`requestId: navcat_8055392e`, `timeOrigin: 1797189087547.5`) rendered `سگ`, `گربه` (`0` fallback). Tab switch recorded `visibilitychange` `["hidden", "visible"]`, `0` browser refresh requests, `0` upstream requests, `0` fallback, and unchanged `timeOrigin`. | **Pass** |
| 2 | Home, return after expiry (`+3,720s`) with `1000ms` delayed replacement | Tab return started `1` `/api/app/navigation/categories` request (`200`) and `1` upstream category request. Mid-flight during the delay, `سگ` and `گربه` remained visible (`0` fallback). After completion, Header updated in place (`sameDocument: true`, `refreshOutcome: "applied_fresh"`) to `دسته تازه ۱`, `دسته تازه ۲`, matching disk snapshot `requestId: navcat_1d86c710`. | **Pass** |
| 3 | Immediate `503` after refresh, fresh `/account` tab | Direct HTTP and fresh `1440×900` Chrome tab returned HTTP `200`, `دسته تازه ۱`, `دسته تازه ۲` in both server HTML and hydrated DOM, `requestId: navcat_1d86c710`, `0` fallback, and `0` upstream attempts. | **Pass** |
| 4 | Sustained `503`, isolated server restart with same cache, fresh `/account` tab | Restarted only isolated `node server.js` reusing `.next/cache`; direct HTTP and fresh `1440×900` Chrome tab returned HTTP `200`, `دسته تازه ۱`, `دسته تازه ۲` in server HTML and hydrated DOM, `requestId: navcat_1d86c710`, `0` fallback, and `0` upstream attempts. | **Pass** |
| 5 | Tab return with controlled persistence failure (`+7,440s`, `chmod 0555`), then restart under `503` + retry | Browser refresh returned HTTP `503` (`X-Navbar-Category-Status: persistence_failure`, `X-Navbar-Category-Request-Id: navcat_f16b3846`); server logged `navbar_categories_upstream_request_started`, `navbar_categories_upstream_request_succeeded`, `navbar_categories_snapshot_persist_failed`, and `navbar_categories_refresh_completed` under `navcat_f16b3846`. Mounted Header kept `دسته تازه ۱`, `دسته تازه ۲`, `refreshOutcome: "persistence_failed_preserved"`, unchanged `expiresAt`, `0` fallback, and same document; disk snapshot kept `navcat_1d86c710`. After restoring `0755` under `503` and restarting only isolated `server.js`, `/account` returned HTTP `200` with `دسته تازه ۱`, `دسته تازه ۲` (`navcat_1d86c710`, `cacheState: "stale"`, `0` fallback, `0` upstream attempts). A subsequent tab return (`+20s` past cooldown) with healthy upstream recovered `سگ`, `گربه` (`navcat_c0817553`). | **Pass** |

#### Focused regression coverage & validation

- **Focused Header category tests (`node --test apps/storefront/scripts/test-navbar-category-cache.mjs`):** `18/18` passed, adding deterministic regressions for:
  - Failed durable snapshot write lifecycle (HTTP `503` `persistence_failure`, sanitized logs, mounted Header `persistence_failed_preserved` without advancing deadline, coalesced callers sharing `requestId`, fresh-controller restart under `503` recovering the prior durable snapshot without leaking memory-only results, cold-start persistence fallback, and later successful retry).
  - Independent concurrent writers sharing the same snapshot path (deterministic reverse completion order, mutual exclusion across compare-and-publish, independent controllers sharing one file, failed rename cleanup preserving last committed snapshot, dead-PID lock reclamation, and bounded lock-contention timeout).
- **Storefront TypeScript validation (`pnpm --filter @petshop/storefront exec tsc --noEmit`):** passed (`0` errors).
- **Storefront ESLint (`pnpm --filter @petshop/storefront lint`):** passed (`0` errors, 6 pre-existing unrelated warnings).
- **Isolated production build (`NODE_ENV=production next build`):** passed (`21/21` routes compiled cleanly).
- **Whitespace check (`git diff --check`):** passed.
- **Cleanup & attribution:** All temporary verification processes and `/tmp/petshop-isolated-verify-navcat` were stopped and removed; `:8000` dev server, `:9000` Medusa, `apps/storefront/.next`, and local DB remained untouched. Original live production incident attribution remains open pending production request-boundary capture.

### Expired lock owner can overwrite a newer snapshot

**Open, reproduced at the file-store boundary.** The current lock serializes ordinary contention, but an expired owner can still publish after another writer takes over. The [stale-lock takeover](../../apps/storefront/src/lib/data/navbar-category-loader.ts#L488) permits reclaiming an age-expired lock even when its owner process is alive. The [publish path](../../apps/storefront/src/lib/data/navbar-category-loader.ts#L570) then renames the older writer's temp file without an ownership guarantee spanning the publish operation.

**Reproduction:** Use two independent stores sharing one temporary snapshot path and a short test lock timeout for stale ownership (`staleLockMs: 10`). Pause writer A, which carries the older validation, at `beforeRename`. Let its lock expire while its process remains alive. Let writer B acquire the lock and commit the newer validation. Read the file and verify B's request ID. Resume A. A fresh reader now sees A's older request ID.

- [x] **P2 — Prevent a superseded lock owner from publishing.** Make the ownership guarantee cover the compare-and-publish operation, including stale recovery. A standalone token check followed by a separate rename leaves a race between those operations. Add a deterministic regression using a controlled clock and barriers for the A/B sequence above. Also verify bounded contention, recovery after a genuinely dead owner, and preservation of the last usable snapshot after a write failure.
- [x] **Repeat the production-mode same-cache restart regression.** Build the current checkout in isolation. After a successful tab-return refresh, switch the category API to 503 and load Account directly. Restart only the isolated server with the exact same cache, keep the 503 enabled, and load Account directly again. Both loads must return HTTP 200 and show the newly committed ordered roots and matching validation ID in server HTML and hydrated DOM, without the generic fallback. Record upstream request counts and keep this browser result separate from the file-store concurrency test.

### Expired-owner lock safety fix and independent same-cache restart rerun — 2026-12-13

Resolved the open expired-lock-owner race in Header category snapshot storage (`createFileNavbarCategorySnapshotStore` in [`navbar-category-loader.ts`](../../apps/storefront/src/lib/data/navbar-category-loader.ts)) while preserving the prior persistence-failure contract (`503 persistence_failure` without memory-only leakage), 1-hour freshness policy (`3600s`), and Header tab-return refresh behavior.

#### Storage fix and supported filesystem/process guarantees

- **Live-owner non-takeover:** Removed age-based (`staleLockMs`) preemption for live local PIDs. Because POSIX `rename(2)` cannot atomically verify a lock token, preventing takeover of a live local owner eliminates the token-check-then-rename TOCTOU window across the entire compare-and-publish critical section.
- **Atomic `link(2)` lock creation:** Lock files (`<snapshot>.lock` and `<snapshot>.lock.reclaim`) are written completely to a unique `.init.<pid>.<id>` file and published via `link(2)` (`EEXIST` signals contention; non-`EEXIST` errors such as `EACCES`/`EROFS` fail fast).
- **Serialized dead-owner reclamation:** Dead local PIDs (`ESRCH`), recycled self-PIDs (detected via per-process `PROCESS_INSTANCE_ID`), and long-corrupt lockfiles are reclaimed through a serialized `.reclaim` coordinator that re-verifies reclaimability and expected token before unlinking the dead lock and immediately linking the new owner's lock. Foreign-host locks remain bounded by `staleLockMs`.
- **Supported guarantees:** Scoped to **single-host POSIX local filesystems** supporting atomic `link(2)` and same-directory atomic `rename(2)` within a **shared PID namespace**. If an unrelated live local process reuses a crashed owner's exact PID (`!= self`), lock acquisition fails closed (waits/times out safely rather than corrupting a live owner); multi-host/NFS setups without atomic local `link(2)` and PID semantics require an external shared lock/store.

#### Deterministic file-store concurrency results (separate from browser verification)

`node --test apps/storefront/scripts/test-navbar-category-cache.mjs` passed **`19/19`** using controlled `now`, `monotonicNow`, `sleep`, and deferred barriers (no timing-dependent real sleeps):

- **Expired live owner — wait then publish:** Writer A (`navcat_expired_old_a`, `T1`) paused at `beforeRename` while `wallClockMs` advanced `+60,000ms` past `staleLockMs: 10`. Writer B (`navcat_expired_new_b`, `T2`) blocked at `onLockContention` without acquiring while A held the lock; after A resumed and released, B acquired and published `navcat_expired_new_b`, and a fresh reader recovered `T2`.
- **Expired live owner — bounded timeout then publish:** With pre-committed `navcat_base_0` (`T0`), A paused at `beforeRename` past `staleLockMs: 10` while B hit bounded `lockTimeoutMs: 50` (`Timed out acquiring navbar category snapshot lock`), preserving `navcat_base_0`. After A resumed and released, B retried and committed `navcat_timeout_new_b` (`T2`).
- **Genuinely dead owner & concurrent reclaimers:** Verified immediate reclamation of a real exited child PID (`spawnSync`, confirmed `ESRCH`), mutual exclusion across two concurrent reclaimers hitting `beforeStaleReclaim` simultaneously (max 1 inside critical section, newer `navcat_reclaim_new` retained), and immediate reclamation of a recycled self-PID (`instanceId` mismatch).
- **Failed write preservation:** Confirmed a simulated `beforeRename` error preserves the prior committed snapshot (`navcat_self_recycle_new`) and leaves only `navbar-categories-v1.snapshot.json` on disk (no leftover `.lock`, `.reclaim`, `.init`, or `.tmp` files).

#### Independent production-mode same-cache restart browser results

Built the current working tree in isolation (`/tmp/petshop-isolated-verify-lockfix`, Next.js `15.5.20`, `BUILD_ID: 1h094OcV8sxO_ubwp6TtD`, `21/21` routes compiled) with a separate clean `.next/cache`, loopback proxy intercepting only server-side `GET /store/product-categories`, controlled clock offset (`+3,720s`), and Chrome `--headless=new` (`1440×900`):

| Step | Scenario | Observed production browser & HTTP result | Upstream `GET /store/product-categories` count | Status |
|---|---|---|---|---|
| 1 | Home tab hide → `+3,720s` expiry → tab return with `1000ms` delayed replacement | Tab 1 transitioned `hidden` → `visible` on return (`sameDocument: true`, `1` browser refresh request). During the `1000ms` delay, `سگ` and `گربه` remained visible (`fallbackCount: 0`). Upon completion, Header updated in place (`applied_fresh`) to `["دسته تازه ۱", "دسته تازه ۲"]`, committed `requestId: "navcat_43cf8974"` to `navbar-categories-v1.snapshot.json`, and left zero lock/temp files. | `1` (plus `2` initial Home load requests during setup) | **Pass** |
| 2 | Immediate `503` after refresh → direct `/account` in fresh tab | Raw HTTP and Chrome document both returned HTTP `200`, ordered roots `["دسته تازه ۱", "دسته تازه ۲"]` (`allVisible: true`), matching `requestId: "navcat_43cf8974"`, and `0` `nav-categories-link` fallback in both server HTML and hydrated DOM (`0` browser refresh requests). | `0` | **Pass** |
| 3 | Sustained `503` → restart ONLY isolated `server.js` reusing exact same `.next/cache` → direct `/account` in fresh tab | Raw HTTP and Chrome document both returned HTTP `200`, ordered roots `["دسته تازه ۱", "دسته تازه ۲"]` (`allVisible: true`), matching `requestId: "navcat_43cf8974"`, and `0` `nav-categories-link` fallback in both server HTML and hydrated DOM (`0` browser refresh requests, `0` category server logs). | `0` (no upstream category request attempted) | **Pass** |

#### Final checks, cleanup, and attribution

- `node --test apps/storefront/scripts/test-navbar-category-cache.mjs` — `19/19` passed.
- `pnpm --filter @petshop/storefront exec tsc --noEmit` — passed (`0` errors).
- `pnpm --filter @petshop/storefront lint` — passed (`0` errors, 6 pre-existing unrelated warnings).
- `git diff --check` — passed (no whitespace errors).
- **Blocked / out-of-scope checks:** None of the requested checks were blocked; signed-in standalone OTP verification was not part of this 3-step guest rerun.
- **Cleanup & attribution:** Temporary isolated build, cache, proxy, and browser processes were stopped and `/tmp/petshop-isolated-verify-lockfix` was removed; existing `:8000` `next dev`, `:9000` Medusa, `apps/storefront/.next`, and local database remained intact. **Original live production incident attribution remains open** pending live request-boundary capture.

### Final independent browser verification after the lock fix

Rebuilt the current working tree in isolation with Next.js 15.5.20 and served it in production mode (build ID `n2mevhAGqjBf_byXOokQv`). Used real Chrome tab activation at 1440 × 900 and advanced the isolated browser and server clocks by 3,720 seconds to simulate expiry. The test used a loopback category proxy and its own cache directory.

| Scenario | Observed result |
|---|---|
| Return to Home before cache expiry | The two original root links stayed visible. No Header refresh request or fallback appeared. |
| Return to Home after cache expiry | One browser refresh and one upstream category request ran. The previous roots stayed visible during the delayed response. The Header then displayed the replacement root, `Review root`, without a reload or fallback. Validation ID `navcat_e43502e6` was committed to disk. |
| Direct Account load with the upstream set to 503 | HTTP 200. Server HTML and the hydrated browser both showed `Review root` with validation ID `navcat_e43502e6` and no generic Categories fallback. |
| Direct Account load after server restart with the exact same cache, upstream still set to 503 | **Pass.** HTTP 200. Server HTML and the hydrated browser still showed the newly committed `Review root` and the same validation ID, with no generic Categories fallback. The restarted server made zero upstream category requests. |

All 19 focused tests and `git diff --check` passed. No source or test files changed during this verification. The original live production incident attribution remains open.

### Concurrent recovery can remove a replacement reclamation lock

**Open, reproduced at the file-store boundary.** When a contender encounters a reclaimable coordinator, [the reclamation path](../../apps/storefront/src/lib/data/navbar-category-loader.ts#L599) reads and classifies `.lock.reclaim`, then removes that pathname in a separate operation. A delayed contender can remove a different, live coordinator installed after its read. The live owner can continue reclamation after losing coordination, allowing two reclaimers to act on observations of the same dead primary lock. One can then remove an already-replaced primary lock and enter the compare-and-publish section concurrently with its live owner.

**Deterministic reproduction:** Seed a dead primary lock and a dead reclamation coordinator. Pause contender B immediately before it removes the dead coordinator. Let A remove that coordinator, acquire a replacement, and pause before it removes the dead primary lock. Resume B so it removes A's coordinator using its earlier stale observation. Let C acquire the coordinator, classify the same dead primary lock, and pause before removing it. Resume A so it acquires a live primary lock and pauses before publishing its older snapshot. Resume C so it removes A's live primary lock and publishes a newer snapshot. A fresh reader sees C's validation. Resume A and read again. The older validation from A has replaced C's newer validation. The reproduction used barriers around filesystem operations in a temporary directory, with no production access.

- [x] **Prevent stale coordinator and primary-lock removal.** Ensure that an observation of a stale lock cannot authorize removal of a replacement live lock, and that no stale recovery path can create overlapping compare-and-publish sections. Cover the sequence above with a deterministic regression. Preserve bounded contention, recovery from genuine owner interruption, atomic snapshot visibility, and preservation of the last usable snapshot on failure.
- [x] **Repeat the isolated production same-cache restart check.** After a successful tab-return refresh, switch the category API to 503 and load Account directly before and after restarting only the server with the exact same cache. Verify HTTP 200, the newly committed roots and validation ID in server HTML and hydrated DOM, no generic Categories fallback, and the upstream request count. Record browser evidence separately from the concurrency regression.

### Concurrent lock recovery fix and same-cache restart verification — 2026-12-13

Resolved the open finding **“Concurrent recovery can remove a replacement reclamation lock”** in Header category snapshot storage (`createFileNavbarCategorySnapshotStore` in [`navbar-category-loader.ts`](../../apps/storefront/src/lib/data/navbar-category-loader.ts)) while preserving the existing Header tab-return refresh behavior, `503 persistence_failure` contract, last-known-good availability, and `apps/storefront/.next` / `:8000` dev server / `:9000` Medusa state.

#### Pre-fix deterministic reproduction

- Before modifying `navbar-category-loader.ts`, ran the exact A/B/C sequence against the prior `.lock` + `.lock.reclaim` protocol with barriers on `rm` and `link`: B paused before `rm(.lock.reclaim)`, A replaced `.lock.reclaim` and paused before `rm(.lock)`, B deleted A's live `.lock.reclaim` (`reclaimPath exists? false`), C acquired `.lock.reclaim` and paused before `rm(.lock)`, A acquired live `.lock` and paused at `beforeRename` (`navcat_abc_old_a`), C removed A's live `.lock` and published `navcat_abc_new_c`, and resuming A overwrote disk with `navcat_abc_old_a` (`AssertionError: Expected newest validation navcat_abc_new_c to survive after A resumed, but got navcat_abc_old_a`).

#### Lock protocol fix and supported filesystem/process guarantees

- **Atomic directory-token lock (`<snapshot>.lock/<token>.lock`):** Replaced the regular-file `.lock` + `.lock.reclaim` protocol with a single directory lock (`navbar-categories-v1.snapshot.json.lock/`) holding a uniquely named `<uuid>.lock` metadata file:
  - **Acquire:** Writes complete JSON metadata into a private staging directory (`<lockDir>.init.<pid>.<id>/<token>.lock`) and atomically `rename(2)`s it onto `<snapshot>.lock`. POSIX directory `rename(2)` succeeds only when `<snapshot>.lock` does not exist or is empty, and fails with `ENOTEMPTY`/`EEXIST` when non-empty. Non-contention filesystem errors (`EACCES`, `EROFS`, etc.) fail fast.
  - **Release:** Unlinks only this owner's unique `<token>.lock` filename and calls empty-only `rmdir(<snapshot>.lock)` (which atomically fails with `ENOTEMPTY` if another writer already replaced the empty lock directory).
  - **Stale recovery:** No `.lock.reclaim` coordinator or recursive lock-directory removal exists. On contention, contenders read `<snapshot>.lock` entries, preserve all live-owner non-preemption rules (`staleLockMs` never preempts a live local owner), unlink only the exact observed stale filename (`<deadToken>.lock` or aged corrupt entry name), and call empty-only `rmdir(<snapshot>.lock)`. A delayed contender's `unlink(<deadToken>.lock)` gets `ENOENT` and its `rmdir` gets `ENOTEMPTY` if a live replacement `<newToken>.lock` was already installed, so stale observations can never remove a replacement live lock or create overlapping compare-and-publish sections.
- **Supported guarantees (`server-client-boundaries.md` updated):** Scoped to **single-host POSIX local filesystems** supporting atomic directory `rename(2)` (over nonexistent/empty directories), empty-only `rmdir(2)`, token-scoped `unlink(2)`, and same-directory atomic file `rename(2)` within a **shared PID namespace**. PID reuse by an unrelated live local process (`!= self`) fails closed (bounded contention timeout). Multi-host/NFS setups without these local filesystem and PID semantics remain out of scope and require an external shared lock/store.

#### Deterministic concurrency results (separate from browser verification)

- `node --test apps/storefront/scripts/test-navbar-category-cache.mjs` — **`20/20` passed** (including all existing expired-live-owner, dead-PID, recycled-self-PID, bounded-timeout, and failed-write tests plus the new `concurrent stale lock recovery cannot remove a replacement live lock or regress committed validation` suite using `options.fs` barriers and controlled clocks):
  - **A/B/C concurrent stale-token removal + primary recovery:** B and C paused before `unlink(dead-primary-abc.lock)` while A reclaimed and held live `<tokenA>.lock` at `beforeRename`. Resumed B and C each hit `ENOENT` on stale `unlink` and `ENOTEMPTY` on directory `rename`; A's `<tokenA>.lock` remained intact (`maxConcurrentInsideCritical: 1`), and C's newest `navcat_abc_new_c` survived after all three finished.
  - **Stale `rmdir` remover paused after `unlink`:** B unlinked `dead-primary-rmdir.lock` leaving `<snapshot>.lock` empty and paused before `rmdir`; A atomically replaced the empty directory with `<tokenA>.lock`; B's resumed `rmdir` failed with `ENOTEMPTY`, C contended cleanly, and `navcat_rmdir_new_c` survived (`maxConcurrentInsideCritical: 1`).
  - **Release `rmdir` paused after `unlink`:** A released `<tokenA>.lock` and paused before `rmdir`; B acquired `<tokenB>.lock`; A's resumed `rmdir` failed with `ENOTEMPTY`, B's lock stayed intact, and `navcat_rel_c` survived (`maxConcurrentInsideCritical: 1`).
  - **Corrupt lock entry recovery with delayed remover:** B paused before `unlink(corrupt-entry.lock)` while A reclaimed and held `<tokenA>.lock`; B's resumed `unlink` hit `ENOENT`, A's lock stayed intact, and `navcat_corrupt_new_b` survived (`maxConcurrentInsideCritical: 1`), leaving only `navbar-categories-v1.snapshot.json` on disk in every subcase.

#### Isolated production-mode same-cache restart browser verification

Built an isolated copy of the updated working tree (`NODE_ENV=production MEDUSA_INTERNAL_URL=http://127.0.0.1:9000 next build`, Next.js `15.5.20`, `BUILD_ID: r8dRIKyW5BrnkFOSvX9k8`, `21/21` routes compiled) and served `node server.js` behind a loopback category proxy intercepting only server-side `GET /store/product-categories`, with a separate `.next/cache`, `+3,720s` clock offset (`clock-preload.cjs`), and Chrome `--headless=new` via CDP at `1440×900`:

| Step | Scenario | Observed production browser & HTTP result | Upstream `GET /store/product-categories` count | Status |
|---|---|---|---|---|
| 1 | Home tab hide → `+3,720s` expiry → `1000ms` delayed replacement → tab return | Initial Home rendered `["سگ", "گربه"]` (`requestId: "navcat_e6e36db6"`, `timeOrigin: 1797191167890.4`, `0` fallback). Switching away yielded `visibilityState: "hidden"`. Returning to Tab 1 (`visibilityEvents: ["hidden", "visible"]`) triggered `1` `/api/app/navigation/categories` request (`sameDocument: true`); mid-flight during the `1000ms` proxy delay, `["سگ", "گربه"]` stayed visible (`0` fallback). Upon completion, Header updated in place (`applied_fresh`) to `["دسته جایگزین ۱", "دسته جایگزین ۲"]`, committed `requestId: "navcat_9bd7b705"` to `navbar-categories-v1.snapshot.json`, and left zero `.lock`/`.tmp` files. | `1` (during tab-return refresh) | **Pass** |
| 2 | Immediate `503` after refresh → direct `/account` in fresh tab | Raw HTTP and fresh `1440×900` Chrome tab returned HTTP `200`, ordered roots `["دسته جایگزین ۱", "دسته جایگزین ۲"]` (`allVisible: true`), matching `requestId: "navcat_9bd7b705"`, and `0` `nav-categories-link` fallback in both server HTML and hydrated DOM. | `0` | **Pass** |
| 3 | Sustained `503` → restart ONLY isolated `server.js` reusing exact same `.next/cache` → direct `/account` in fresh tab | Restarted only `node server.js` reusing `.next/cache`. Raw HTTP and fresh `1440×900` Chrome tab returned HTTP `200`, ordered roots `["دسته جایگزین ۱", "دسته جایگزین ۲"]` (`allVisible: true`), matching `requestId: "navcat_9bd7b705"`, and `0` `nav-categories-link` fallback in both server HTML and hydrated DOM (`0` category server logs). | `0` (no upstream category request attempted) | **Pass** |

#### Final checks, cleanup, and attribution

- `node --test apps/storefront/scripts/test-navbar-category-cache.mjs` — `20/20` passed.
- `pnpm --filter @petshop/storefront exec tsc --noEmit` — passed (`0` errors).
- `pnpm --filter @petshop/storefront lint` — passed (`0` errors, 6 pre-existing unrelated warnings).
- `git diff --check` — passed (no whitespace errors).
- **Blocked / out-of-scope checks:** None of the requested checks were blocked; signed-in standalone OTP verification was not part of this 3-step guest rerun.
- **Cleanup & attribution:** Temporary isolated build, cache, proxy, and headless Chrome processes were stopped and `/tmp/petshop-isolated-verify-reclaimfix` was removed; `:8000` `next dev`, `:9000` Medusa, `apps/storefront/.next`, and local database remained intact. **Original live production incident attribution remains open** pending live request-boundary capture.

### Independent production browser rerun after the reclamation fix

Built a fresh isolated copy of the current working tree with Next.js 15.5.20 and served it in production mode. Used real Chrome tab activation at 1440 × 900, a loopback category proxy, a separate cache directory, and a 3,720-second clock offset to simulate expiry.

| Scenario | Observed result |
|---|---|
| Home tab return before expiry | The original roots remained visible. Zero Header refresh requests, no fallback, and unchanged browser document. |
| Home tab return after expiry | One browser refresh and one upstream category request. The original roots remained visible during the delayed response. The Header then showed the replacement root, `Review root`, without reload or fallback, and committed validation ID `navcat_bc849f4f`. |
| Upstream configured to return 503, direct Account load before restart | HTTP 200. Server HTML and the hydrated browser showed the replacement root with the committed validation ID and no generic Categories fallback. |
| Upstream still configured to return 503, direct Account load after restarting only the server with the exact same cache | **Pass.** HTTP 200. Server HTML and the hydrated browser preserved `Review root` and validation ID `navcat_bc849f4f` with no fallback. The proxy recorded zero category requests while the 503 condition was active. |

All 20 focused tests, including the concurrent stale recovery regression, and `git diff --check` passed. Only this report changed during the independent verification.

Independent build ID: `9JAoYFr1tRKeJS9LQX1yd`.
