---
title: 'Storefront internal server error experience'
type: 'feature'
created: '2026-08-13'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'd50676c705ec01da953e243cd43659ead32aefb5'
context:
  - '{project-root}/_bmad-output/project-context.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/apps/storefront/docs/platform/routing.md'
  - '{project-root}/apps/storefront/docs/platform/server-client-boundaries.md'
  - '{project-root}/apps/storefront/docs/ui/i18n-and-rtl.md'
  - '{project-root}/apps/storefront/docs/ui/styling-and-responsive.md'
  - '{project-root}/apps/storefront/docs/ui/accessibility.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Unexpected Storefront application/server failures presently have no root App Router error experience. The only scoped error boundary is the blog fallback, so users can receive the generic framework treatment instead of a safe, branded Persian recovery state.

**Approach:** Add a minimal Next.js 15 App Router error-boundary pair that composes one reusable client error state. It will preserve the current site’s warm pet motif, tokens, RTL/i18n, responsive layout, and Button/Link conventions while avoiding data, CMS, and backend dependencies.

## Boundaries & Constraints

**Always:** Use App Router `error.tsx` for normal route/runtime failures and a minimal root `global-error.tsx` fallback; both delegate to one component. Keep client behavior at the interactive boundary only; use `reset()` for retry; use the canonical localized link for `/`; store every new static Persian string in `common.json`; apply semantic landmarks, visible focus styles, and `role="alert"`; use only existing tokens, brand asset/CSS motif, UI primitives, and icon package; ensure mobile navigation clearance when the normal `(main)` shell is present.

**Ask First:** Adding a dependency, new image asset, a third action, an API/CMS query, or changing navigation/footer/layout behavior outside the error fallback.

**Never:** Create `pages/500.*`, expose an error message/digest/stack or implementation details, fetch Store/CMS/customer data, force a browser reload as retry, alter normal commerce or routing behavior, or leave an intentional-error trigger in source.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Route failure | A child route under `src/app` throws during render | Closest root route error boundary presents the branded Persian 500 state with retry and home recovery. | Error stays available to Next.js logging; it is not shown to customers. |
| Root-layout failure | Root layout cannot render its normal providers/chrome | `global-error.tsx` emits a standalone `html`/`body` recovery document with no data, translations, layout, or API dependency. | Same safe client `reset()` recovery action; no technical details render. |
| Retry | Visitor activates the retry button | The supplied App Router `reset()` is called, preserving Next.js recovery behavior. | No forced `window.location` reload. |
| Narrow viewport | 320px through tablet and desktop widths | Text, visual, and actions remain legible/tappable with no overflow; buttons stack then become an RTL-safe row when room permits. | The normal-shell state preserves mobile-bottom-nav clearance. |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/app/layout.tsx` -- root App Router layout and the boundary a root `error.tsx` cannot catch.
- `apps/storefront/src/app/(main)/layout.tsx` -- standard header/footer/mobile-navigation shell which root-error descendants retain when it is healthy.
- `apps/storefront/src/app/(main)/blog/error.tsx` -- existing Next.js client-boundary/reset implementation to supersede with the shared experience or retain only if its context requires distinct handling.
- `apps/storefront/src/components/ui/not-found-state.tsx` -- branded 404 reference: server-safe composition, pet motif, container/heading/button conventions, RTL responsive rhythm.
- `apps/storefront/src/components/ui/{button,container,heading,index.ts}` -- canonical primitives/barrel for actions, layout, hierarchy, and exports.
- `apps/storefront/src/modules/common/components/localized-client-link/index.tsx` -- canonical client link wrapper for recovery navigation.
- `apps/storefront/src/lib/i18n/locales/fa/common.json` -- verified source for Persian UI copy.
- `apps/storefront/tailwind.config.ts` -- project token, radius, typeface, breakpoint, and color definitions.

## Active Implementation Constraints

- Affected application: `apps/storefront` only; repository and Storefront `AGENTS.md` rules control.
- Preserve the App Router server/client boundary: only the reusable interactive error UI and boundary wrappers are client components; normal pages/layouts remain untouched and server-first.
- No service, query, cache, OpenAPI, money, CMS, backend, or deployment work is in scope.
- Add static labels to the common Persian locale file; match current `NotFoundState` and hero visual language using named Tailwind tokens rather than raw new colors.
- Validate with `pnpm --filter @petshop/storefront exec tsc --noEmit`, lint, build, `git diff --check`, and controlled browser rendering at mobile/tablet/desktop without committing a trigger.

## Tasks & Acceptance

**Execution:**
- [x] `apps/storefront/src/components/ui/server-error-state.tsx` and barrel -- created a focused, client-safe 500 presentation with a lightweight pet/brand visual, all localized labels, `reset` callback, and a secondary home link using current primitives/tokens.
- [x] `apps/storefront/src/app/error.tsx` -- added the root route-level Next.js 15 error boundary which delegates to the shared state and catches descendants outside narrower boundaries.
- [x] `apps/storefront/src/app/(main)/error.tsx` -- added a main-shell error boundary so ordinary storefront page failures retain the established header, footer, and mobile-navigation shell while still sharing the recovery state.
- [x] `apps/storefront/src/app/global-error.tsx` -- added a standalone minimal global fallback document that delegates to the same visual without translations, providers, navigation, footer, or data dependencies.
- [x] `apps/storefront/src/app/(main)/blog/error.tsx` -- composed the shared state so the existing blog boundary uses the same robust 500 experience and retains local recovery behavior.
- [x] `apps/storefront/src/lib/i18n/locales/fa/common.json` -- added a durable `serverError` group and 500 metadata text without hardcoded customer copy.

**Acceptance Criteria:**
- Given an unexpected descendant rendering failure, when Next.js invokes a route error boundary, then a Persian branded 500 state appears without raw error detail and offers accessible retry and home actions.
- Given a root-layout rendering failure, when ordinary providers/layout chrome are unavailable, then a minimal standalone global recovery document still renders without Storefront, CMS, or backend data.
- Given retry is selected, when the error boundary receives Next.js’s reset callback, then it calls that callback exactly as the recovery mechanism.
- Given the standard shell remains healthy, when the page is viewed under `(main)`, then the existing header/footer convention remains available and the fallback does not overlap mobile navigation.
- Given 320px, `md`, `small`, and desktop widths, when rendered in RTL, then content is centered, actions stay keyboard/touch accessible, visual decoration is hidden from assistive technology, and no horizontal overflow occurs.

## Spec Change Log

## Design Notes

Use the current 404 card as the family reference but differentiate 500 with a calm alert/repair visual and an olive/cream card rather than a destination-not-found cue. Normal error boundaries can rely on the root translation/provider tree and standard chrome; the global fallback cannot, so it receives resolved fallback strings as props and uses only static HTML/CSS/client retry. This keeps the user-facing state visually aligned while guaranteeing a failure in the root layout does not make the recovery view fragile.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront exec tsc --noEmit` -- expected: TypeScript reports no errors.
- `pnpm --filter @petshop/storefront lint` -- expected: no lint errors.
- `pnpm --filter @petshop/storefront build` -- expected: App Router error boundaries build successfully; note its configured TypeScript-error exemption.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**
- In a temporary local-only development scenario, trigger a descendant render error and a root-layout-equivalent fallback check without committing source changes; confirm the correct boundary, `reset()` retry behavior, `/` navigation, no raw error information, and no API-dependent rendering.
- Inspect 320px, 768px, 1024px, and desktop widths for RTL order, readable long Persian copy, focus rings, tap targets, no overflow, and normal-shell mobile-navigation clearance.

## Suggested Review Order

**Shared recovery experience**

- One reusable, token-based RTL state powers every error boundary.
  [`server-error-state.tsx:23`](../../apps/storefront/src/components/ui/server-error-state.tsx#L23)

- Existing UI barrel exposes the shared state without a parallel component system.
  [`index.ts:15`](../../apps/storefront/src/components/ui/index.ts#L15)

**App Router boundary coverage**

- Main-route failures retain the existing header, footer, and mobile navigation.
  [`(main)/error.tsx:11`](../../apps/storefront/src/app/(main)/error.tsx#L11)

- Root descendants outside the main group receive the same localized recovery experience.
  [`error.tsx:11`](../../apps/storefront/src/app/error.tsx#L11)

- Root-layout failures render a standalone styled document with no provider or API dependency.
  [`global-error.tsx:15`](../../apps/storefront/src/app/global-error.tsx#L15)

- Blog’s existing scoped boundary now follows the common 500 treatment.
  [`blog/error.tsx:11`](../../apps/storefront/src/app/(main)/blog/error.tsx#L11)

**Localized customer copy**

- Persian 500 labels and metadata remain in the canonical shared locale resource.
  [`common.json:38`](../../apps/storefront/src/lib/i18n/locales/fa/common.json#L38)
