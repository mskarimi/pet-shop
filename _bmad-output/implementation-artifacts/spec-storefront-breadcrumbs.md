---
title: 'Reuse accessible RTL breadcrumbs across storefront pages'
type: 'feature'
created: '2026-07-26'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'dc20cb160873be361a4685c5c96212fb054e15aa'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/_bmad-output/project-context.md'
---

<frozen-after-approval reason="user authorized the complete BMAD implementation workflow in the task request">

## Intent

**Problem:** Return and shipping pages duplicate inline breadcrumb markup, while category and product pages lack an accessible, SEO-aware location trail despite having real category data.

**Approach:** Extract one server-compatible UI primitive fed only normalized items, build category/product paths from the current Medusa data and existing category URL convention, and migrate all four page types without changing catalog behavior.

## Boundaries & Constraints

**Always:** Keep routes server-first; use `common.json` static labels, logical RTL DOM order, valid `nav`/ordered-list semantics, visible focus states, and existing Tailwind tokens. Reuse `/categories/[root]?category=child` URLs. Fetch product categories and the existing category hierarchy server-side only; preserve product hydration, policy layout, metadata, filtering, cart, pricing, and inventory behavior.

**Ask First:** Adding a product-category canonical field, backend/API contract, category-index segment, client interaction, dependency, or structured-data pattern beyond the existing project.

**Never:** Duplicate breadcrumb UI, hard-code categories/handles, select `product.categories[0]`, introduce client fetching/effects, link the current item, expose IDs, create an invalid category link, or add BreadcrumbList JSON-LD when the storefront has no established schema utility.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Policy page | Static page label | `خانه` link followed by non-linked current label through the shared component | N/A |
| Nested category | Tree/index has arbitrary ancestors | Root-to-current trail; known linked nodes use existing root/query URL semantics | Missing name omitted; missing handle is text; visited IDs stop cycles |
| Product category selection | One or more real public category IDs | Resolve each valid path; choose deepest, then lexical handle/ID path key; product title is current | No valid category yields `خانه / product title` |
| Long Persian path | Narrow viewport or long labels | Logical DOM order, wrapping `min-w-0` labels, no document overflow | Separators decorative and hidden from AT |

</frozen-after-approval>

## Active Implementation Constraints

- `AGENTS.md`: inspected route, data wrappers, OpenAPI, callers, translations and relevant views; make the smallest scoped storefront-only change and run requested checks.
- `apps/storefront/AGENTS.md`: place cross-domain UI in `components/ui`; keep routes server-first, static text in `common.json`, existing URL/service patterns, RTL, responsive behavior, and mandatory review.
- `project-context.md` and storefront guides: preserve strict nullable types, server/client boundaries, i18next, logical utilities, and existing `getCategoryHref` filtering semantics.
- `_bmad/custom/project-rule-enforcement.md`: record concrete local evidence and completion validation in this artifact.

## Code Map

- `apps/storefront/src/views/policies/index.tsx` -- current duplicated policy breadcrumb markup.
- `apps/storefront/src/components/ui/*` -- canonical reusable primitive location and barrel.
- `apps/storefront/src/views/category/{index,sections/category-products-section,utils}/` -- server category composition and hierarchical URL/tree helpers.
- `apps/storefront/src/app/(main)/products/[handle]/page.tsx` and `src/queries/products.ts` -- product detail server/hydrated fetch fields.
- `apps/storefront/src/views/product/{index,sections/product-main-section}.tsx` -- product breadcrumb placement before gallery/info.
- `apps/storefront/src/lib/data/categories.ts` -- existing hierarchy query; no new API service.

## Tasks & Acceptance

**Execution:**
- [x] `src/components/ui/breadcrumb.tsx`, `index.ts` -- add typed server-compatible normalized breadcrumb presentation with semantic RTL-safe markup and focus styling.
- [x] `src/lib/breadcrumbs.ts` -- add strict, pure category path and deterministic product-path helpers using visited IDs, usable labels/handles, and existing category href generation.
- [x] `src/views/policies/index.tsx`, `common.json` -- replace inline policy markup with normalized shared items and localized accessible label.
- [x] `src/views/category/*` -- assemble the active root/query-selected category trail above catalog content without duplicate data requests.
- [x] `src/app/(main)/products/[handle]/page.tsx`, `src/queries/products.ts`, `src/views/product/*` -- request real product categories, resolve hierarchy once server-side, and place the shared trail before the gallery/info without altering interactions.
- [x] `_bmad-output/implementation-artifacts/spec-storefront-breadcrumbs.md` -- record final behavior, review, validation, and status.

**Acceptance Criteria:**
- Given returned or shipping pages, when rendered, then both use exactly the shared accessible breadcrumb and retain their container/spacing.
- Given a category at any hierarchy depth or malformed parent data, when rendered, then its valid root-to-current path is deterministic, finite, and uses only safe existing category links.
- Given a multi-category product, when rendered, then its breadcrumb uses the deepest valid real path with a stable lexical tie-breaker; uncategorized products show home and title only.
- Given Persian keyboard/screen-reader/mobile use, when any breadcrumb renders, then DOM order is home-to-current, current is non-link text with `aria-current="page"`, separators are hidden, focus remains visible, and long labels do not cause page overflow.

## Design Notes

`Breadcrumb` receives explicit home items from each server caller; it does not import translations or data types. The path helper makes a complete category index from existing list data, walks `parent_category_id` (falling back to populated parent objects), reverses the finite result, and emits only named items. Catalog links use the path root as `/categories/:root` and descendant `category` query parameter, matching `getCategoryHref`. Products request `*categories` and reuse one `listCategories()` hierarchy request; no JSON-LD is added because no schema/absolute-URL utility exists and there is no established structured-data output.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront exec tsc --noEmit` -- TypeScript check (record existing tooling failures separately).
- `pnpm --filter @petshop/storefront lint` -- no change-attributable lint errors.
- `pnpm --filter @petshop/storefront build` -- route/server boundary compiles.
- `git diff --check` -- no whitespace errors.

**Manual checks:** `/returned`, `/shipping`, root/nested/deep category paths, categorized/multi-category/uncategorized products at 320/375/768/1024/1280/1440; inspect RTL DOM order, links/current state, keyboard focus, long labels, no overflow, no duplicate calls, and no console/hydration errors.

## Implementation Record

**Workflow and agents:** BMAD quick-dev plan-code-review with the repository project-rule gate. Discovery covered the policy view, category/product routes and callers, data wrappers/services/query hooks, generated OpenAPI, Medusa store route defaults, generated SDK types, metadata, translations, SEO utilities, responsive/accessibility guides, and related completed/in-review BMAD artifacts. The implementation, adversarial review, and edge-case review were run in-process; no collaborator was spawned.

**Existing breadcrumb inventory and cleanup:** `views/policies/index.tsx` contained the sole breadcrumb implementation: inline `nav > ol`, home `Link`, `/` list item, and current span, shared by both policy pages through `breadcrumbs: { home, current }`. It had no reusable API and used its current label as the nav name. It is replaced by `components/ui/breadcrumb.tsx`; no policy-page breadcrumb JSX, separator styling, or second catalog component remains.

**Component API/location:** `BreadcrumbItem` is `{ label: string; href?: string; current?: boolean }`. `Breadcrumb` takes normalized `items`, localized `ariaLabel`, and optional `className`; server callers explicitly prepend the i18next `navigation.home` item. It neither fetches nor knows Medusa/route data.

**Category and product behavior:** `lib/breadcrumbs.ts` indexes actual category records plus populated parent/child relations, walks `parent_category_id`/parent links with visited IDs, reverses to root-to-current, omits nameless segments, and leaves handleless segments unlinked. Category views use the existing root route plus `category` query convention through `getCategoryHref`, preserve `sortBy`, and only honor selected descendants. Product pages request `*categories`, then—after `notFound()`—load the existing public hierarchy. Every matching product category path is resolved; invalid/missing-name paths are excluded; duplicate paths collapse; the deepest path wins; equal depths use a stable handle-or-ID lexical key. No category produces home plus product title.

**Presentation/accessibility/SEO:** The DOM remains home-to-current under the root RTL direction; flex wrapping, `min-w-0`, and `break-words` prevent page overflow without interactive truncation. The component emits named `nav`, ordered list, links only for safe non-current items, non-linked `aria-current="page"` text, decorative `aria-hidden` separators, and existing focus-ring utilities. `breadcrumb.ariaLabel` was added; existing `navigation.home` and policy title keys are reused. No BreadcrumbList JSON-LD was added: no storefront schema pattern or absolute-URL utility exists, so adding it would create an unestablished SEO surface.

**Files:** Created `src/components/ui/breadcrumb.tsx`, `src/lib/breadcrumbs.ts`, and this artifact. Modified the UI barrel, policy view/callers, category view, product route/view/types/client detail query, and Persian translations. No backend, API contract, dependency, metadata, cart, price, inventory, or category-route change was made. No test framework exists, so no test file was added.

**Review and validation:** BMAD adversarial/edge review found and fixed: hierarchy data is not requested before product `notFound()`; equal-depth category choices avoid locale-dependent ordering; category query selections are restricted to actual descendants; handleless paths stay visible but unlinked; parent cycles stop at visited IDs. `corepack pnpm --filter @petshop/storefront build` compiled and generated `/returned`, `/shipping`, category, and product routes. Generated static policy HTML contains the localized named nav, ordered list, home link, and `aria-current`. `git diff --check` passed. The required normal TypeScript command stops on TS6 `target`/`baseUrl` deprecations; the `--ignoreDeprecations 6.0` retry has only pre-existing CSS, product-price/query, and OTP errors and none in changed breadcrumb paths. Lint is blocked before analysis by the pre-existing `eslint-config-next/core-web-vitals` ESM-resolution issue. Browser navigation on ports 8000/8001 returns server 500 before page rendering because the local running storefront runtime is unhealthy; responsive live verification at 320–1440 and catalog-data variants therefore remains blocked, while source/build/static-output validation covers the rendered policy markup.

## Project Rule Compliance

- Instruction files reviewed: `AGENTS.md`, `apps/storefront/AGENTS.md`, `_bmad/custom/project-rule-enforcement.md`.
- Rules applied: server-first route/view composition; shared UI placement; real Medusa data through existing wrappers; current query key/hydration preserved; i18next-only static copy; logical RTL/responsive utilities; no new dependency, endpoint, or client request.
- Validation performed: OpenAPI and backend store-route/type inspection; focused TypeScript attempts; lint attempt; production build; generated HTML semantic inspection; diff whitespace check; adversarial and edge-case review.
- Exceptions: no implementation-rule exception. Existing TypeScript/lint faults and the unhealthy local runtime are recorded above.

## Suggested Review Order

**Path construction and selection**

- Resolves malformed category hierarchy and deterministic multi-category product paths.
  [`breadcrumbs.ts:50`](../../apps/storefront/src/lib/breadcrumbs.ts#L50)

- Places the normalized trail before product content using real server-fetched category data.
  [`index.tsx:37`](../../apps/storefront/src/views/product/index.tsx#L37)

- Loads categories only after the product not-found boundary.
  [`page.tsx:76`](../../apps/storefront/src/app/(main)/products/[handle]/page.tsx#L76)

**Reusable accessible presentation**

- Renders semantic, focus-visible RTL-safe breadcrumb items without data coupling.
  [`breadcrumb.tsx:17`](../../apps/storefront/src/components/ui/breadcrumb.tsx#L17)

- Migrates both policy pages through their shared layout.
  [`index.tsx:67`](../../apps/storefront/src/views/policies/index.tsx#L67)

**Catalog integration and supporting contracts**

- Preserves root/query category navigation while placing the active path above catalog content.
  [`index.tsx:31`](../../apps/storefront/src/views/category/index.tsx#L31)

- Keeps client product refetches category-complete after hydration.
  [`products.ts:29`](../../apps/storefront/src/queries/products.ts#L29)

- Supplies the localized accessible nav label.
  [`common.json:5`](../../apps/storefront/src/lib/i18n/locales/fa/common.json#L5)
