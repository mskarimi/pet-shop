---
title: 'Storefront blog listing visual redesign'
type: 'feature'
created: '2026-07-27'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'bda72e5'
context:
  - '/Users/sadegh/Work/project/website/pet-shop/_bmad-output/project-context.md'
  - '/Users/sadegh/Work/project/website/pet-shop/AGENTS.md'
  - '/Users/sadegh/Work/project/website/pet-shop/apps/storefront/AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The working server-rendered blog and category listing pages present articles with minimal layout, basic category links, generic pagination, and block-style loading/empty/error states. They do not yet convey the polished, RTL-first editorial experience expected from the storefront.

**Approach:** Redesign only the existing listing presentation using the current route props and Strapi-mapped models: compact localized headers, link-based category chips, a responsive card grid, refined card/pagination/states, and matching skeletons. Preserve all routes, metadata, JSON-LD, data calls, order, filtering, pagination calculations, and detail-page behavior.

## Boundaries & Constraints

**Always:** Keep route pages server-first and untouched unless their existing localized label prop needs a static translation. Reuse `ArticleCard` through a listing-only variant so its homepage and detail related-card presentation is unchanged. Use current `Container`, `Heading`, `Breadcrumb`, `Button`, `Badge`, image/media handling, `formatBlogDate`, `readingTime`, Tailwind tokens, and `common.json`. Retain semantic links/articles/headings, visible focus rings, logical RTL styling, 16:9 image stability, reduced-motion-safe hover feedback, and current empty/error decision paths.

**Ask First:** Any change that needs category data on the category route beyond the already supplied category, changes a route/page data prop, alters article-card behavior outside listing pages, adds dependencies, or requires a new test framework.

**Never:** Modify CMS/backend files, Strapi schemas/config/permissions, APIs, services, mappers, queries/cache/revalidation, request parameters, ordering/filtering/pagination logic, SEO/metadata/structured data/sitemap, detail-page composition, or URLs. Do not add client filtering, refetches, fake data, inline hex colors, carousels, masonry, a UI library, or hardcoded Persian UI copy.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Listing data | Existing ordered paginated articles and categories | Same article sequence, category links, detail links, and pagination URLs in the editorial layout | N/A |
| Sparse card | Missing cover, date, blocks, or category description | Fixed image fallback and omission of missing metadata without broken separators | N/A |
| No results | Existing empty main/category result | Localized contextual empty panel; category panel includes a crawlable link to all articles | Do not treat request errors as empty |
| Route failure/loading | Existing route state | Redesigned localized error panel/retry and card-shaped route skeleton | Preserve boundary and timing |

</frozen-after-approval>

## Active Implementation Constraints

- `AGENTS.md` + `apps/storefront/AGENTS.md`: make the smallest storefront-only UI change; inspect routes/data callers and use `common.json`; preserve server-only Strapi boundary, RTL, and responsive behavior.
- `apps/storefront/docs/architecture/blog-system.md`: listing pages remain published-only server routes over mapped models with no new requests or data transformations.
- `apps/storefront/docs/ui/{i18n-and-rtl,styling-and-responsive,accessibility}.md`: use logical RTL layout, current tokens and `cn`, semantic controls, focus rings, touch-sized links, stable skeleton dimensions, and responsive overflow checks.
- `_bmad/custom/project-rule-enforcement.md`: verify every changed file against these rules and record commands/scope evidence.

## Code Map

- `apps/storefront/src/app/(main)/blog/{page,loading,error}.tsx` -- server data/metadata and existing route states; only labels/loading/error presentation are eligible.
- `apps/storefront/src/app/(main)/blog/category/[categorySlug]/{page,loading}.tsx` -- category data/metadata boundary; loading reuses the main listing state.
- `apps/storefront/src/views/blog/{index,category}.tsx` -- current list/category composition, breadcrumb/JSON-LD ownership, ordered article mapping, and pagination props.
- `apps/storefront/src/views/blog/components/{article-card,pagination}.tsx` -- reusable card and existing URL pagination presentation; card is also used by homepage/detail and needs a scoped variant.
- `apps/storefront/src/components/ui/{container,heading,breadcrumb,badge,button,skeleton}.tsx` -- existing primitives to retain.
- `apps/storefront/src/lib/i18n/locales/fa/common.json` -- static Persian blog UI copy.
- `apps/storefront/docs/architecture/blog-system.md` -- canonical compact blog listing rendering guidance.

## Tasks & Acceptance

**Execution:**
- [x] Blog view components -- add small presentational listing header/category-nav/grid/empty-state helpers only where they reduce duplication; compose them in main/category views without changing data props, ordering, JSON-LD, breadcrumb items, or pagination inputs.
- [x] `article-card.tsx` -- add a listing variant with stable cover area, category badge, clamped Persian typography, optional metadata, semantic article/link, restrained motion, and focus state; retain default visual behavior for homepage/detail callers.
- [x] `pagination.tsx` -- restyle existing previous/next links and active page indicator while keeping exact `?page=` href generation, rel values, RTL-readable direction, and `aria-current`.
- [x] Route states and translations -- add localized static copy; make skeletons mirror card geometry; present friendly, contextual empty/error panels without changing rendering conditions or retry behavior.
- [x] `apps/storefront/docs/architecture/blog-system.md` -- add compact listing UI guidance covering reusable listing components, grid breakpoints, category chips, states, and no-data-boundary rule.
- [x] Verification -- run relevant storefront lint/build/typecheck equivalent, `git diff --check`, inspect data-layer diff absence, and manually review requested routes at 320/375/768/1024/1440px with RTL/focus/overflow/state checks; live browser verification was blocked by the existing local `/blog` HTTP 500.

**Acceptance Criteria:**
- Given existing main or category listing data, when its route renders, then articles appear in their original order in a one/two/three-column RTL grid with unchanged detail/category/pagination URLs.
- Given a user navigates categories or pages by keyboard/touch, when a link is focused or active, then its state is visible and all navigation remains semantic/crawlable.
- Given optional article fields are absent, when its card renders, then the card remains visually stable and only unsupported metadata is omitted.
- Given a listing is loading, empty, or errors, when the current route state renders, then it is localized, accessible, visually consistent, and preserves current data/error semantics.
- Given the diff is reviewed, when implementation completes, then no CMS/backend/data-layer/SEO/detail-route file or request behavior has changed.

## Design Notes

The category route intentionally receives only a category and its articles. It gets the same compact editorial header and breadcrumb language, but no global category chip strip is introduced there because doing so would add or alter data flow. The main listing can style its already supplied category links as horizontally scrollable chips on phones and wrapping chips at larger widths.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront lint` -- no lint errors.
- `pnpm --filter @petshop/storefront exec tsc --noEmit` -- report result; no standalone typecheck script exists and Next build ignores TypeScript errors.
- `pnpm --filter @petshop/storefront build` -- report actual outcome, including environment/data-source blockers if any.
- `git diff --check` -- no whitespace errors.

**Manual checks:**
- Inspect `/blog`, `/blog?page=2`, a valid category URL, and its page-two URL at 320, 375, 768, 1024, and 1440px; verify RTL, long text, missing-media/metadata layout, no horizontal overflow, focus/reduced-motion behavior, breadcrumb wrapping, and pagination semantics.
- Confirm the changed-file list excludes `apps/cms`, `apps/backend`, `src/lib/strapi`, query/API files, and article-detail route files.

## Project Rule Compliance

- Instruction files reviewed: `AGENTS.md`, `apps/storefront/AGENTS.md`, project context, project rule enforcement, and the applicable blog/UI/platform/testing/documentation guides.
- Applied: listing views only consume existing props; routes retain server rendering and data calls; the shared card has an opt-in listing variant; static copy is in `common.json`; UI uses semantic Tailwind tokens, logical RTL styling, focus states, and existing primitives.
- Validation: build passed and includes both listing routes; `git diff --check` passed; scope diff contains no CMS, backend, Strapi data boundary, query/API, SEO, or detail-route changes. Lint and normal TypeScript checks are blocked by pre-existing ESM/TS6 configuration errors; the diagnostic TypeScript run reports only unrelated pre-existing errors.
- Exceptions: no test runner exists; live responsive browser verification could not run because the already-running local `/blog` returned HTTP 500.

## Suggested Review Order

**Listing composition**

- Reuses current route props while supplying the editorial hierarchy and state composition.
  [`index.tsx:39`](../../apps/storefront/src/views/blog/index.tsx#L39)

- Applies the same visual language to category listings without adding category requests.
  [`category.tsx:30`](../../apps/storefront/src/views/blog/category.tsx#L30)

**Reusable presentation**

- Owns compact headers, responsive grid, category chips, and contextual empty state.
  [`listing.tsx:10`](../../apps/storefront/src/views/blog/components/listing.tsx#L10)

- Keeps homepage/detail defaults intact while providing the listing-only card treatment.
  [`article-card.tsx:8`](../../apps/storefront/src/views/blog/components/article-card.tsx#L8)

- Preserves the exact URL pagination contract with RTL-oriented visual controls.
  [`pagination.tsx:7`](../../apps/storefront/src/views/blog/components/pagination.tsx#L7)

**Route polish and copy**

- Extends only static server labels; fetching and metadata remain untouched.
  [`page.tsx:10`](../../apps/storefront/src/app/(main)/blog/page.tsx#L10)

- Matches loading/error states to the card grid and announces errors accessibly.
  [`loading.tsx:3`](../../apps/storefront/src/app/(main)/blog/loading.tsx#L3)
  [`error.tsx:5`](../../apps/storefront/src/app/(main)/blog/error.tsx#L5)

- Documents the reusable listing constraints and responsive behavior.
  [`blog-system.md:26`](../../apps/storefront/docs/architecture/blog-system.md#L26)
