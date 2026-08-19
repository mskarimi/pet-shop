---
title: "Strapi site CMS phase one"
type: "feature"
created: "2026-08-19"
status: "done"
review_loop_iteration: 0
baseline_commit: "e9e65d4e917b78f564f4bd8c5670f534abd3a5fd"
context:
  - "{project-root}/AGENTS.md"
  - "{project-root}/apps/cms/AGENTS.md"
  - "{project-root}/apps/storefront/AGENTS.md"
  - "{project-root}/_bmad/custom/project-rule-enforcement.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Home hero/FAQ and the shipping/return policy pages are local storefront copy, so editors cannot publish scoped editorial content or SEO without a storefront deployment.

**Approach:** Add explicit, draft/publish Strapi page models and FAQs, then map published-only payloads at the existing server-only Strapi boundary into the present home and policy views with isolated cache invalidation and safe local fallbacks.

## Boundaries & Constraints

**Always:** Medusa remains the sole commerce source; retain the current Home category/product queries and route/UI ownership. Use explicit Strapi fields/components (never a Dynamic Zone), `shared.seo`, narrow `status=published` queries and population, normalized media, defensive domain mappers, safe Markdown/plain text (no raw HTML), RTL/accessibility, server-only secrets, and least-privilege public reads. Preserve the established blog query/permission contract. Update only the canonical CMS model/API/permission/database docs and storefront CMS/blog architecture docs when their contracts change.

**Ask First:** A safe-copy audit that finds existing affected records requiring a backfill or another destructive/required-field migration; any policy-content model that cannot reproduce the current page without changing the approved policy meaning; need for preview, public writes/uploads, generic page building, or any other page migration.

**Never:** Store commerce data in Strapi; migrate footer/navigation/products/categories/checkout/account or unrelated pages; expose drafts, API tokens, raw responses, authors, or write actions; use `populate=*`, client CMS fetches, raw HTML, or broaden Article/Category/Author permissions.

## I/O & Edge-Case Matrix

| Scenario                     | Input / State                                 | Expected Output / Behavior                                                                  | Error Handling                                        |
| ---------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Published editorial page     | Valid published Home/FAQ/Shipping/Return data | Mapped hero, FAQ, policy content and SEO render; Medusa category/product UI stays unchanged | N/A                                                   |
| Draft or unpublished content | Public request                                | Strapi excludes it; no draft reaches the storefront                                         | Local fallback or omitted CMS-only section            |
| CMS unavailable/malformed    | Timeout, non-2xx, or invalid response         | Home commerce still renders; policy routes retain safe local copy/metadata                  | Log safe server context; never leak URL/token/payload |
| Webhook change               | Valid authenticated Strapi event              | Revalidate only page/FAQ tags, affected routes, metadata, and sitemap                       | Reject missing/invalid secret with 401                |

</frozen-after-approval>

## Code Map

- `apps/cms/src/api/{article,category}/content-types/*/schema.json`, `src/components/shared/seo.json` — existing draft/publish, relation, SEO conventions.
- `apps/cms/src/bootstrap/reconcile-public-blog-permissions.ts`, `src/index.ts` — additive, idempotent Public-role reconciliation.
- `apps/storefront/src/lib/strapi/{client,mappers,media,types,homepage}.ts` — sole server wire boundary, mapping, cache, media conventions.
- `apps/storefront/src/views/home/{index,home-content}.tsx`, `sections/{hero-section,home-faq-section,home-faq-accordion}.tsx` — Medusa hydration and current editable section composition.
- `apps/storefront/src/app/(main)/{shipping,returned}/page.tsx`, `src/views/policies/*` — static metadata and policy presentation to convert while retaining layout.
- `apps/storefront/src/app/api/app/strapi/revalidate/route.ts`, `src/app/sitemap.ts` — webhook and sitemap invalidation/entries.
- `apps/{cms,storefront}/docs/{content-model,api,auth-permissions,database,architecture}` — canonical cross-app contract locations.

## Tasks & Acceptance

**Execution:**

- [x] `apps/cms/src/api/{home-page,shipping-page,return-page,faq}/content-types/*/schema.json` and `src/components/sections/*.json` — add descriptive, page-specific draft/publish models: Home Hero + FAQ section relation, FAQ collection, structured policy sections/steps/notes, related CTA, and reused SEO; audit/backfill/rollback plan precedes any requiredness enforcement.
- [x] `apps/cms/src/bootstrap/reconcile-public-blog-permissions.ts`, `src/index.ts` — extend the existing additive reconciler for only the published read actions needed by the four new public resources; retain Article/Category behavior and report the generic reconciliation result accurately.
- [x] `apps/storefront/src/lib/strapi/{client,types,mappers}.ts` plus a narrow page-content module — add explicit published fetches, cache tags `strapi:home`, `strapi:faq`, `strapi:shipping`, `strapi:return`, mapped editorial/SEO/policy types, media normalization, and non-throwing page-level fallback helpers.
- [x] `apps/storefront/src/views/home/*` — pass mapped hero/FAQ data from the server into the existing sections; keep category/product fetching, category links, interaction boundary, and local fallback copy intact.
- [x] `apps/storefront/src/app/(main)/{shipping,returned}/page.tsx`, `src/views/policies/*` — derive metadata and policy props from mapped CMS data with safe local fallback; render structured Markdown/plain text without HTML and preserve the current semantic responsive layout.
- [x] `apps/storefront/src/app/{api/app/strapi/revalidate/route.ts,sitemap.ts}` — authenticate then selectively invalidate scoped tags/routes and add published, indexable Shipping/Return sitemap entries while honoring `noIndex`.
- [x] Canonical CMS/storefront documentation — record schemas, published REST shape, least-privilege reads, database rollout, cache/webhook, and fallback contracts without duplicating blog guidance.
- [x] Focused existing-pattern tests where feasible; otherwise manually verify API draft exclusion, malformed CMS response, authenticated revalidation, RTL/accessibility, metadata/sitemap, and Commerce behavior.

**Acceptance Criteria:**

- Given an editor publishes Home Hero and FAQ records, when the home page renders, then its editable editorial fields appear without a deployment while category/product data and links remain Medusa-derived.
- Given an editor publishes Shipping or Return content/SEO, when a visitor opens its route, then the current policy layout displays that mapped content and published SEO metadata without exposing drafts.
- Given a scoped publish/unpublish webhook, when its secret is valid, then only the relevant tags/routes and sitemap are revalidated; an invalid secret changes nothing.
- Given Strapi is unavailable, when Home, Shipping, or Return is requested, then no commerce path breaks and a safe local fallback/omission renders without raw HTML or secret leakage.

### Review Findings

- [x] [Review][Patch] Render short Site CMS Markdown safely [apps/storefront/src/views/home/sections/home-faq-accordion.tsx:38] — added a constrained `react-markdown` renderer that skips raw HTML, blocks images, validates links, and preserves policy heading structure.
- [x] [Review][Patch] Reject slash-backslash local links [apps/storefront/src/lib/strapi/mappers.ts:152] — CTA mappers now reject protocol-relative and backslash-prefixed external URL forms.

## Design Notes

Use one compact `sections.policy-content` component (repeatable structured sections with title, description, list items, steps, and notes as needed) only if it maps directly to the existing `PolicyPage` props; it is a shared schema component, not a generic block/page builder. Related-page links are explicit local href/label/description fields so policy pages do not create circular Strapi relations or introduce navigation ownership.

## Verification

**Commands:**

- `pnpm --filter cms build` — Strapi model/admin build succeeds.
- `pnpm --filter @petshop/storefront lint` — storefront lint succeeds or known tooling failure is recorded.
- `pnpm --filter @petshop/storefront build` — route/config build succeeds; it is not a TypeScript guarantee.
- `git diff --check` — no whitespace errors.

**Manual checks:** Public API returns only published records; denied webhook returns 401; a valid scoped webhook refreshes the intended route/sitemap; Home remains usable when CMS fails; policy page has one `h1`, logical headings/lists, RTL and focus behavior at mobile/desktop widths; no CMS secret/raw payload reaches browser code.

## Project Rule Compliance

- Affected applications: CMS schemas/permissions/docs; Storefront server-only content boundary, routes, views, sitemap, and docs.
- Applied: explicit published-only Strapi reads, mapped media/domain types, Medusa-only commerce reads, local fallbacks, no raw HTML/public writes, and scoped revalidation.
- Validation: CMS build; storefront lint/build; TypeScript diagnostics reviewed; `git diff --check`; adversarial and edge-case review.
- Exceptions: no running CMS database was available to perform the required published-Home/unpublished-FAQ runtime probe; production rollout instructions require it before release.

## Suggested Review Order

**Published content boundary**

- Explicit fields, published relation filtering, and isolated cache tags.
  [`client.ts:227`](../../apps/storefront/src/lib/strapi/client.ts#L227)

- Defensive mapping prevents raw Strapi shapes and unsafe local links from reaching views.
  [`mappers.ts:135`](../../apps/storefront/src/lib/strapi/mappers.ts#L135)

**CMS contract and permissions**

- Page-oriented Home model owns Hero, FAQ section, and FAQ relation.
  [`schema.json:14`](../../apps/cms/src/api/home-page/content-types/home-page/schema.json#L14)

- Bootstrap adds only anonymous reads required by published storefront delivery.
  [`reconcile-public-content-permissions.ts:6`](../../apps/cms/src/bootstrap/reconcile-public-content-permissions.ts#L6)

**Storefront composition and invalidation**

- Home keeps Medusa category/product prefetch while injecting mapped editorial content.
  [`index.tsx:20`](../../apps/storefront/src/views/home/index.tsx#L20)

- Webhook authenticates, identifies known types, and invalidates only their affected content.
  [`route.ts:14`](../../apps/storefront/src/app/api/app/strapi/revalidate/route.ts#L14)

- Sitemap honors mapped `noIndex` without indexing unavailable site-CMS policy pages.
  [`sitemap.ts:16`](../../apps/storefront/src/app/sitemap.ts#L16)

**SEO and presentation**

- Shipping route derives canonical, sharing, robots, and fallback metadata from mapped SEO.
  [`page.tsx:8`](<../../apps/storefront/src/app/(main)/shipping/page.tsx#L8>)
