---
title: 'Storefront blog article detail visual redesign'
type: 'feature'
created: '2026-07-28'
status: 'done'
review_loop_iteration: 0
baseline_commit: '3ea026377582eb04e94f6129d0384d23ef65c5d9'
context:
  - '/Users/sadegh/Work/project/website/pet-shop/_bmad-output/project-context.md'
  - '/Users/sadegh/Work/project/website/pet-shop/AGENTS.md'
  - '/Users/sadegh/Work/project/website/pet-shop/apps/storefront/AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The working Persian RTL article route presents accurate Strapi content but uses a sparse, single-width layout and minimal rich-content styling, which makes long-form reading feel less polished than the redesigned blog listing.

**Approach:** Restyle only the existing article-detail presentation with a layered editorial layout, compact semantic metadata, stable cover treatment, readable rich-content typography, matching related cards/loading state, and a localized return link while preserving every data, routing, SEO, and cache behavior.

## Boundaries & Constraints

**Always:** Keep the route server-first and retain its exact article/related inputs, `getArticle`, `relatedArticles`, query hydration, view tracker, metadata, canonical, JSON-LD, breadcrumb items, and not-found/error paths. Reuse current `Container`, `Breadcrumb`, `Heading`, `Badge`, `ArticleCard`, `next/image`, `react-markdown`, `formatBlogDate`, `readingTime`, Tailwind tokens, Medusa icons, and i18next `common.json`. Use semantic `article`/heading/time/link markup, RTL-safe logical layout, visible focus states, responsive overflow containment, reduced-motion-safe transitions, and no inline colors.

**Ask First:** A change to article data contracts, API/query/service/mapper code, route/metadata/structured-data behavior, a new dependency, author data beyond the mapped name/avatar, a client-side table-of-contents, or share controls that require a new convention/toast integration.

**Never:** Modify CMS/backend files, Strapi schemas/config/permissions, APIs, request parameters, mappers, React Query keys/hooks, Strapi fetching, related-article logic, view counting, caching/revalidation, SEO/canonical/JSON-LD/sitemap, rich-text format/sanitization, or article URLs. Do not add requests, fabricate metadata, duplicate the breadcrumb, introduce a UI library, hardcode Persian copy, replace the renderer, or convert the full page to a Client Component.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Complete article | Existing mapped article, blocks, and related entries | Same data appears in a wide header/cover layer and a centered 768px reading column | N/A |
| Sparse article | Missing cover, author, date, media alt, or related entries | Omit only the unavailable visual element; preserve stable spacing and no empty metadata separators | N/A |
| Rich Markdown | Existing GFM heading, list, table, code, image, or external link | Semantic, RTL-first typography; tables/code scroll inside their own containers; external-link safety remains intact | Do not alter Markdown safety rules |
| Route loading/error/not-found | Existing route states and lookup outcomes | Matching loading geometry; existing error retry and `notFound()` decisions remain unchanged | Never turn errors into missing content |

</frozen-after-approval>

## Active Implementation Constraints

- `AGENTS.md` + `apps/storefront/AGENTS.md`: make the smallest storefront-only change; retain server Strapi boundary and use existing i18next, RTL, component, and validation patterns.
- `apps/storefront/docs/architecture/blog-system.md`: article blocks remain published-only mapped data rendered through safe Markdown/native block components; no raw HTML or duplicate parsing/data reads.
- `apps/storefront/docs/{platform/server-client-boundaries,ui/i18n-and-rtl,ui/styling-and-responsive,ui/accessibility}.md`: retain a server view with the view-tracker as the only client leaf; use logical RTL styles, tokens, semantics, focus rings, image stability, and mobile overflow containment.
- `_bmad/custom/project-rule-enforcement.md`: record inspected data/path evidence, apply every instruction scope to changed files, and confirm no data-layer/SEO/CMS/backend drift in review.

## Code Map

- `apps/storefront/src/app/(main)/blog/[articleSlug]/page.tsx` -- owns unchanged Strapi reads, metadata/not-found, hydration, and static labels supplied to the view.
- `apps/storefront/src/views/blog/article.tsx` -- current article composition, breadcrumb/JSON-LD ownership, metadata, cover, back navigation, tracker, and related section.
- `apps/storefront/src/views/blog/components/{article-body,markdown}.tsx` -- typed dynamic-zone and safe GFM rendering; visual element transforms are the allowed typography surface.
- `apps/storefront/src/views/blog/components/{article-card,article-related-query-content}.tsx` -- existing reusable related-card and hydrated related-content presentation.
- `apps/storefront/src/app/(main)/blog/[articleSlug]/loading.tsx` -- route-level geometry-only loading state.
- `apps/storefront/src/components/ui/{breadcrumb,container,heading,badge,button}.tsx` -- existing primitives/style conventions to reuse without modification.
- `apps/storefront/src/lib/i18n/locales/fa/common.json` -- canonical static Persian blog labels.
- `apps/storefront/docs/architecture/blog-system.md` -- canonical compact blog rendering guidance.

## Tasks & Acceptance

**Execution:**
- [x] `article.tsx` -- composed existing data into an editorial header, optional responsive cover surface, 768px reading column, compact icon metadata, and clear localized return navigation; JSON-LD, breadcrumb entries, tracker, related inputs, and all data values are unchanged.
- [x] `article-body.tsx` and `markdown.tsx` -- restyled existing native/GFM blocks for Persian long-form reading, semantic heading hierarchy, responsive media, accessible links, RTL quote/list treatment, and contained table/code overflow without changing parsing/safety.
- [x] `article-related-query-content.tsx` and `article-card.tsx` -- added a detail-only related-card variant and section spacing while preserving the related query and non-detail card consumers.
- [x] `loading.tsx` and `common.json` -- mirrored article-detail geometry; no new localized static labels were required, so `common.json` remains unchanged and no copy is hardcoded.
- [x] `docs/architecture/blog-system.md` -- added compact canonical article-detail presentation guidance: 768px reading width, responsive overflow, optional-section rule, reusable components, and accessibility/RTL constraints.
- [x] Verification -- ran storefront lint, diagnostic TypeScript equivalent, production build, `git diff --check`, scoped diff review, and attempted local browser verification; documented repository/service blockers.

**Acceptance Criteria:**
- Given a valid mapped article, when `/blog/[articleSlug]` renders, then it has one readable `h1`, unchanged breadcrumb/category URLs, unchanged metadata values, a wider cover/header surface, and a centered 680–820px body without clientifying the article.
- Given optional cover, description, author, date, media, or related data is absent, when the page renders, then no empty region, broken separator, invalid image, or repeated current article is introduced.
- Given existing Markdown includes headings, lists, links, images, tables, and code, when it renders at 320–1440px, then hierarchy, RTL alignment, external-link safety, and local horizontal overflow all remain correct.
- Given the existing loading/error/not-found paths execute, when they render, then their timing/decisions remain unchanged and the loading geometry matches the redesigned detail page.
- Given the completed diff is reviewed, when it is compared with the data boundary, then no CMS/backend/API/query/service/mapper/route data/SEO/JSON-LD/cache/view-count file or behavior changed.

## Design Notes

The header and cover remain inside the existing `narrow` (1024px) container; the body is constrained with `max-w-3xl` (768px), which aligns with Persian line height and prevents desktop text from becoming too wide. No table of contents is added: heading extraction and stable IDs would require a second content traversal or renderer behavior beyond this presentation-only scope. No share controls are added because the feature has no existing share/toast convention.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront lint` -- report actual ESLint result.
- `pnpm --filter @petshop/storefront exec tsc --noEmit` -- diagnostic equivalent; report its result because no standalone typecheck script exists.
- `pnpm --filter @petshop/storefront build` -- report actual Next build result; note TypeScript-ignore and data-environment limitations if encountered.
- `git diff --check` -- no whitespace errors.

**Manual checks:**
- Inspect valid/long-title/no-cover/table-or-code/invalid-slug article routes at 320, 375, 768, 1024, and 1440px for RTL, one `h1`, wrapping, image stability, contained overflow, focus, loading/error/not-found behavior, and unchanged related cards/URLs. If representative CMS data is unavailable, record the exact blocker rather than claim success.

## Project Rule Compliance

- Instruction files reviewed: `AGENTS.md`, `apps/storefront/AGENTS.md`, `_bmad/custom/project-rule-enforcement.md`, and project context.
- Rules relevant to this task: server-first Strapi blog boundary; i18next static copy; Tailwind tokens/logical RTL layout; semantic accessible UI; narrow app validation; compact canonical documentation.
- How they were applied: only blog view/rendering/loading/documentation presentation files changed; route data/SEO and all CMS/backend/data files remain outside the diff. Existing i18next labels cover all retained UI copy, while semantic article/time/link markup, logical RTL layout, focus rings, image sizing, and local overflow handling were added at the presentation boundary.
- Validation performed: Prettier and `git diff --check` pass. Storefront lint is blocked before source evaluation by the existing `eslint-config-next/core-web-vitals` ESM import. Diagnostic TypeScript reports only pre-existing configuration/source errors outside this diff. Build compiles successfully, then fails linting and unrelated category static generation because the local backend refuses connection. Browser verification is blocked because Next dev rejects the pre-existing conflicting `[articleId]`/`[articleSlug]` API segment names.
- Exceptions: no test runner is installed; no table of contents/share controls are planned because neither is justified by existing low-cost feature conventions. Deferred follow-up records the lint and local-dev blockers.

## Suggested Review Order

**Editorial composition**

- Establishes the wider header/cover layer and constrained Persian reading measure.
  [`article.tsx:52`](../../apps/storefront/src/views/blog/article.tsx#L52)

- Keeps the cover stable without cropping normalized editorial media.
  [`article.tsx:93`](../../apps/storefront/src/views/blog/article.tsx#L93)

**Long-form rendering**

- Styles safe Markdown headings, links, lists, quotes, tables, and code locally.
  [`markdown.tsx:13`](../../apps/storefront/src/views/blog/components/markdown.tsx#L13)

- Preserves typed Strapi blocks while refining native media and quote presentation.
  [`article-body.tsx:6`](../../apps/storefront/src/views/blog/components/article-body.tsx#L6)

**Related content and loading**

- Uses a detail-only card variant with bounded image sizing and accessible focus.
  [`article-card.tsx:15`](../../apps/storefront/src/views/blog/components/article-card.tsx#L15)

- Lays existing related entries out responsively without changing the query.
  [`article-related-query-content.tsx:23`](../../apps/storefront/src/views/blog/components/article-related-query-content.tsx#L23)

- Mirrors header, cover, and reading geometry during route loading.
  [`loading.tsx:4`](../../apps/storefront/src/app/(main)/blog/[articleSlug]/loading.tsx#L4)

**Durable guidance**

- Documents reading width, overflow, responsive grid, and optional-feature boundaries.
  [`blog-system.md:34`](../../apps/storefront/docs/architecture/blog-system.md#L34)
