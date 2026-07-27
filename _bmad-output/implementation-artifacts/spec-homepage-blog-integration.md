---
title: 'Homepage blog integration'
type: 'feature'
created: '2026-07-27'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'cf50565ba33a347a123c8073fba6070aba0883fe'
context:
  - '{project-root}/_bmad-output/project-context.md'
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/apps/cms/AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Published Strapi articles are available only through blog routes, so the homepage lacks real editorial discovery and the primary desktop/mobile navigation lacks a blog destination. Articles also have no real popularity metric.

**Approach:** Add one server-rendered, resilient homepage section from a deterministic merge of narrow newest/popular published article queries; add least-privilege atomic article-view tracking; and expose a localized blog link outside the category mega menu on each applicable navigation surface.

## Boundaries & Constraints

**Always:** Reuse the server-only Strapi client, mapper/media normalizer, `ArticleCard`, i18next `common.json`, Tailwind tokens, and published-only explicit fields/population. Use five cards (three newest, two popular), mapped `Article.id` (Strapi 5 `documentId`, numeric-id fallback) as the deduplication key, stable newest-first visible ordering, then newest/popular backfill. Query eight card candidates per source; never fetch blocks/content. Keep home/server and header/client boundaries narrow, preserve mega-menu behavior, RTL/accessibility, no homepage JSON-LD, and independently omit the section on CMS failure or no results. Use `viewCount` only as approximate session-deduplicated article-detail views, with a database atomic increment and no general public update permission.

**Ask First:** Adding a dependency/test runner, changing the mobile primary-navigation information architecture beyond adding the fifth Blog item, changing schema requiredness after a production audit shows an unsafe rollout, or using a different database mechanism than the verified atomic increment.

**Never:** Create a parallel CMS client/card/API, use `populate=*`, expose drafts/tokens/author email/general article writes, increment on listing/SSR/metadata/sitemap/rerender, fabricate popularity, shuffle results, deduplicate by title, revalidate `/` for each view, or modify Medusa commerce/payment flows.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Homepage articles | Published candidates with overlap | 3 newest + 2 unique popular, then deterministic backfill, at most five cards | Empty sources hide section |
| CMS failure | Homepage Strapi request rejects | Commerce homepage remains usable; section absent | Safe server log; no false empty claim |
| Detail view | Browser first opens published article in session | One POST for its stable document ID, then session key suppresses repeats | Minimal failure is ignored safely |
| Invalid/draft view | Unknown or unpublished document ID | No counter/data exposed or changed | CMS returns not-found-equivalent result |
| Navigation | `/blog`, descendant, or unrelated pathname | Blog active only for exact/segment descendant paths | No category mega-menu state/hover coupling |

</frozen-after-approval>

## Active Implementation Constraints

- `AGENTS.md` / `apps/storefront/AGENTS.md`: server-only narrow Strapi boundary, real data only, `common.json`, smallest client leaf; validate storefront lint/build and diff.
- `apps/cms/AGENTS.md`: schema/custom-route compatibility and least privilege; document safe schema rollout and validate CMS build.
- `_bmad/custom/project-rule-enforcement.md`: record inspected patterns, preserve service/cache/i18n/route boundaries, and complete rule review.

## Code Map

- `apps/storefront/src/lib/strapi/{client,mappers,types}.ts` -- published card queries, mapper identifier contract, cache tags.
- `apps/storefront/src/lib/blog/*` -- pure immutable homepage merge utility.
- `apps/storefront/src/views/home/{index,sections/*}.tsx` -- server fetch/error isolation and semantic article-card grid after commerce discovery.
- `apps/storefront/src/app/(main)/blog/[articleSlug]/page.tsx` and `src/views/blog/*` -- minimal detail-only client tracking leaf.
- `apps/storefront/src/modules/layout/{templates/nav,components/bottom-navigation}` -- standalone desktop/mobility blog links and active state.
- `apps/cms/src/api/article/{content-types,routes,controllers,services}` -- field and controlled increment boundary.
- `apps/*/docs/{architecture,content-model,api,auth-permissions,database}` -- compact durable contracts.

## Tasks & Acceptance

**Execution:**
- [x] `apps/cms/src/api/article/**` -- added `viewCount`, safe backfill migration, and a shared-secret documentId POST route with a published-only atomic increment; core writes remain disabled.
- [x] `apps/storefront/src/lib/strapi/*` and `src/lib/blog/homepage-articles.ts` -- added independently cacheable eight-candidate newest/popular functions and pure typed merge/backfill.
- [x] `apps/storefront/src/views/home/**` -- server-loads/merges with independent failure isolation and renders a one/two/three-column localized reused-card section.
- [x] `apps/storefront/src/views/blog/**` and detail route -- added a sessionStorage-guarded detail-only tracker.
- [x] `apps/storefront/src/modules/layout/**` and `common.json` -- added semantic-token blog links, segment-safe active state, fifth mobile item, and homepage labels.
- [x] `apps/storefront/src/app/api/strapi/revalidate/route.ts` -- editorial webhooks invalidate homepage tag and `/`; increments do not.
- [x] `apps/storefront/docs/**`, `apps/cms/docs/**`, and this spec -- documented selection, cache, security/rollout, translations, testing, and rule compliance compactly.
- [x] `apps/storefront/scripts/test-homepage-articles.mts` -- dependency-free harness covers merge overlap, backfill, ordering, limit, title collision, empty sources, fallback, and immutability; no runner was added.

**Acceptance Criteria:**
- Given enough published articles, when `/` renders, then it has one RTL blog section with exactly five unique cards ordered newest-first then unique popular and deterministic backfill.
- Given fewer or no published articles, when candidates merge, then only unique available cards render or the section is absent.
- Given a card/list/metadata/sitemap render, when it runs, then no view increment happens; given first detail load in a browser session, only one safe increment is attempted.
- Given a draft/nonexistent CMS document, when the increment endpoint is called, then it neither exposes draft data nor changes a count.
- Given a blog route, when either header navigation renders, then Blog is visible/active without entering or altering category mega-menu behavior.

## Design Notes

`Article.id` is already the mapper's stable identifier (Strapi 5 `documentId` before `id`), so widening the public type is unnecessary. The merge returns the selected article list only; no popularity badge or raw count is shown. Homepage queries use a 10-minute cache/tag while normal blog pages retain their established one-hour ISR. CMS editorial webhook revalidates both; view writes wait for time-based popularity refresh.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront lint` -- expected: no new lint errors.
- `pnpm --filter @petshop/storefront build` -- expected: routes and server/client boundaries compile (environment failures reported distinctly).
- `pnpm --filter cms build` -- expected: Strapi schema/custom route builds.
- `pnpm lint`, `pnpm test`, `pnpm build` -- expected: run only to report root-workspace availability; no unexecuted success claim.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:** homepage at 320px/`md`/desktop; no-content/CMS failure; desktop and five-item mobile blog navigation; `/blogger` inactive; published/draft view endpoint; session repeat; RTL/focus/link semantics; webhook versus view cache behavior.

## Project Rule Compliance

- Instruction files reviewed: `AGENTS.md`, `apps/storefront/AGENTS.md`, `apps/cms/AGENTS.md`, project context, and task-relevant canonical docs/skills.
- Applied: one typed server Strapi boundary; explicit published card queries; lowest client tracker; `common.json`; standalone navigation; controlled shared-secret CMS write; atomic increment/backfill; no general public Article update or commerce change.
- Validation: merge harness and CMS build pass; `git diff --check` passes. Storefront lint/build are blocked by the existing ESM `eslint-config-next/core-web-vitals` resolution issue; build otherwise compiles before the unavailable local Strapi sitemap request. TypeScript CLI is blocked by existing TS 6 deprecation configuration; storefront diagnostics also report pre-existing unrelated errors.
- Exceptions: no database safe-copy/runtime endpoint test or browser UI test was available; production must configure `STRAPI_VIEW_INCREMENT_SECRET` in both services and run the documented migration on a safe copy.

## Suggested Review Order

**Homepage selection and cache**

- Starts independent sources together and degrades each ranking source independently.
  [`index.tsx:23`](../../apps/storefront/src/views/home/index.tsx#L23)

- Keeps card queries narrow, published-only, stable, and independently cached.
  [`client.ts:124`](../../apps/storefront/src/lib/strapi/client.ts#L124)

- Encodes immutable quotas, deduplication, and deterministic backfill.
  [`homepage-articles.ts:3`](../../apps/storefront/src/lib/blog/homepage-articles.ts#L3)

**Controlled view metric**

- Enforces shared-secret, published-only CMS mutation before atomic update.
  [`article.ts:7`](../../apps/cms/src/api/article/controllers/article.ts#L7)

- Uses one database increment to avoid concurrent lost updates.
  [`article.ts:12`](../../apps/cms/src/api/article/services/article.ts#L12)

- Proxies browser requests without exposing CMS configuration or responses.
  [`route.ts:5`](../../apps/storefront/src/app/api/blog/articles/[articleId]/view/route.ts#L5)

- Suppresses Strict Mode/session duplicates while allowing failed requests to retry.
  [`article-view-tracker.tsx:5`](../../apps/storefront/src/views/blog/components/article-view-tracker.tsx#L5)

**Navigation and invalidation**

- Adds Blog alongside, never inside, the desktop category mega menu.
  [`index.tsx:45`](../../apps/storefront/src/modules/layout/templates/nav/index.tsx#L45)

- Gives the mobile primary navigation five items and segment-safe Blog activation.
  [`index.tsx:34`](../../apps/storefront/src/modules/layout/components/bottom-navigation/index.tsx#L34)

- Refreshes homepage editorial content without invalidating it for individual views.
  [`route.ts:19`](../../apps/storefront/src/app/api/strapi/revalidate/route.ts#L19)

**Supporting contracts**

- Backfills pre-existing counters before the required field is enforced.
  [`20260727000000-backfill-article-view-count.js:3`](../../apps/cms/database/migrations/20260727000000-backfill-article-view-count.js#L3)

- Exercises deterministic merge edge cases without adding a test dependency.
  [`test-homepage-articles.mts:21`](../../apps/storefront/scripts/test-homepage-articles.mts#L21)
