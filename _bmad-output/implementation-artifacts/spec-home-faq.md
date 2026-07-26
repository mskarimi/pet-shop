---
title: 'Add home-page FAQ'
type: 'feature'
created: '2026-07-26'
status: 'done'
review_loop_iteration: 0
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/_bmad-output/project-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The home page ends with shopping navigation and does not address purchase-stage return and refund concerns.

**Approach:** Add a lightweight Persian RTL FAQ section after category/product discovery and before the final cart/account CTA. Keep its policy content static, task-approved, server-rendered, and translated through the existing i18next resource.

## Boundaries & Constraints

**Always:** Use the four approved FAQ meanings; preserve server-first route/view composition; use `common.json`, existing tokens, `Container`, and the installed Radix accordion primitive; expose all FAQ text in initial HTML; maintain semantic, keyboard-accessible RTL disclosure behavior.

**Ask First:** Adding an FAQ route/link cleanup, optional questions, CMS/API content, structured data, policy details, claims, or a new dependency.

**Never:** Change backend, returns/refunds/payment/wallet flows, catalog queries, footer links, home discovery design, or make delivery/refund/return guarantees. Do not copy the reference site’s wording, policies, branding, or layout.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Initial home render | Four static FAQ items | Section heading, questions, and answers render in server HTML; first answer is visible | No fetch or dependent failure path |
| Keyboard disclosure | Enter/Space on a question | Radix semantic button toggles the selected item, updates `aria-expanded`, and transfers panel association | Single item may remain open; icon remains decorative |
| Long Persian copy/small screen | 320px through desktop | Logical RTL wrapping, full-width touch targets, visible focus ring, no hover dependency | No horizontal overflow or clipped question |

</frozen-after-approval>

## Active Implementation Constraints

- `AGENTS.md`: smallest storefront-only change; retain i18next, RTL, and validation discipline.
- `apps/storefront/AGENTS.md`: static Persian copy belongs in `common.json`; routes stay server-first and client code stays at the interactive leaf.
- `apps/storefront/docs/ui/{accessibility,i18n-and-rtl,styling-and-responsive}.md`: use semantic sections/headings/buttons, Radix keyboard wiring, logical responsive layout, and visible focus styles.
- `_bmad/custom/project-rule-enforcement.md`: apply rule enforcement before each edit and review every changed file against its local pattern.

## Code Map

- `apps/storefront/src/views/home/index.tsx` -- server home composition and hydration boundary.
- `apps/storefront/src/views/home/home-content.tsx` -- current client data-driven discovery sections.
- `apps/storefront/src/views/home/sections/checkout-capabilities.tsx` -- final home CTA, retained after the FAQ.
- `apps/storefront/src/components/ui/{container,accordion}.tsx` -- container pattern and installed Radix primitive evidence; shared accordion styling is not token/RTL-suitable for this new section.
- `apps/storefront/src/lib/i18n/locales/fa/common.json` -- sole static Persian resource.

## Tasks & Acceptance

**Execution:**
- [x] `apps/storefront/src/views/home/sections/home-faq-section.tsx` -- server-provides typed translated FAQ data and semantic section heading.
- [x] `apps/storefront/src/views/home/sections/home-faq-accordion.tsx` -- implements a local, single-open, force-mounted Radix disclosure leaf with token-based RTL/responsive styling.
- [x] `apps/storefront/src/views/home/{index,home-content}.tsx` -- keeps discovery hydrated/client-side while placing the server FAQ between product discovery and checkout CTA.
- [x] `apps/storefront/src/lib/i18n/locales/fa/common.json` -- adds semantic FAQ translation keys for title, description, and four approved items.
- [x] `_bmad-output/implementation-artifacts/spec-home-faq.md` -- records implementation, validation, review, and final status.

**Acceptance Criteria:**
- Given the home page renders, when a visitor reaches content after products, then the four Persian FAQ items appear before the cart/account CTA without interrupting hero or category discovery.
- Given an item is toggled, when activated by keyboard or pointer, then its semantic button, `aria-expanded`, and Radix-associated panel accurately reflect a single-open accordion state.
- Given JavaScript is unavailable or hydration has not completed, when the page source is inspected, then all four questions and answers are present in the server response.
- Given policy wording is reviewed, then it preserves the task-approved meaning without a timeframe, unconditional acceptance, or unverified guarantee.

## Design Notes

Placement is `Hero → categories → newest products → FAQ → checkout capabilities → footer`: return/refund concerns follow primary shopping discovery and precede the final navigation CTA. The first item is open by default for immediately useful content and no layout shift; the other panels stay mounted so their text remains in server HTML. Radix supplies stable trigger/panel IDs, `aria-controls`, Enter/Space handling, and roving focus. No animation is introduced, satisfying reduced-motion behavior. No JSON-LD is added: there is no current structured-data implementation to extend, and visible semantic HTML is sufficient for this limited static section.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront exec tsc --noEmit` -- no changed-file TypeScript errors.
- `pnpm --filter @petshop/storefront lint` -- no changed-file lint errors.
- `pnpm --filter @petshop/storefront build` -- home route/server-client boundary compiles.
- `git diff --check` -- no whitespace errors.

**Manual checks:** 320px, 375px, tablet, and desktop; RTL/long-copy wrapping; focus, Enter, Space, and single-open behavior; reduced motion; rendered server HTML; heading hierarchy; console/hydration state; neighboring home sections; source/copy review.

## Implementation Record

**FAQ content/source of truth:** Four items only; each uses task-approved meaning through `home.faq.items.*` in `common.json`. The used-product answer omits the optional “after review” condition because no customer-facing return-review process is implemented. The remaining answers use the task’s recommended wording, with no added time limit, unconditional acceptance, or support response promise. No optional items were added because no additional customer-facing policy answer is verified.

**Architecture and placement:** `HomeView` remains a server component and owns the page wrapper. Its hydrated `HomeContent` stays the smallest existing client data boundary for hero/category/product discovery. `HomeFaqSection` is server-rendered and passes serializable items to `HomeFaqAccordion`, the only new client leaf. Order is discovery, FAQ, then `CheckoutCapabilities`; the global root layout remains the sole `main` landmark. The shared `components/ui/accordion` was not reused because its hard-coded slate/emerald and left-aligned styles cannot meet the new home token/RTL requirements; the local leaf reuses the already-installed Radix primitive instead.

**Accessibility/SEO:** Single-open, collapsible accordion with the first item open. Radix renders semantic buttons, stable generated trigger/panel IDs, `aria-expanded`, `aria-controls`, region labelling, and Enter/Space/arrow keyboard support. Decorative plus icon is `aria-hidden`; focus rings, full-width triggers, RTL logical text alignment, long-copy wrapping, and `motion-reduce` transition handling are present. `forceMount` keeps every answer in initial server HTML. No FAQ JSON-LD was added: the project has no established structured-data implementation; visible semantic HTML is the bounded SEO decision.

**Scope notes:** No backend/API/CMS/dependency/footer changes. The footer contains only the unrelated `#footer-todo-faq` placeholder; removal or conversion is a follow-up, not this story’s scope. Reference-site pages were reviewed only for concern/order inspiration; no text, policy, timing, layout, branding, or code was copied.

## Review Findings

- [x] [Review][Patch] Avoid nested `main` landmarks in `apps/storefront/src/views/home/index.tsx` -- changed the home wrapper to `div`; `src/app/layout.tsx` remains the sole page `main`.
- [x] [Review][Patch] Complete the BMAD story record -- execution tasks, source decisions, review, validation, and final status are recorded below.

## Validation and Project Rule Compliance

**Workflow/agents:** BMAD quick-dev planning/implementation/review workflow; project rule enforcement gate; independent Blind Hunter, Edge Case Hunter, and Acceptance Auditor review layers. Review result: no remaining code-level findings after the landmark fix.

**Files inspected:** root/storefront instructions; BMAD config/context; home redesign and React Query specs; home route/view/sections/query callers; shared accordion/container; footer; translations; UI/server-client/RTL/accessibility docs; `openapidoc.json`; reference pages.

**Files created:** `apps/storefront/src/views/home/sections/home-faq-{section,accordion}.tsx`; this artifact. **Files modified:** `apps/storefront/src/views/home/{index,home-content}.tsx`; `apps/storefront/src/lib/i18n/locales/fa/common.json`.

**Commands:** `corepack pnpm --filter @petshop/storefront exec tsc --noEmit` blocked by existing TS6 `target`/`baseUrl` deprecations. With `--ignoreDeprecations 6.0`, only pre-existing errors surfaced in root layout CSS imports, `get-product-price`, product query typing, and OTP form typing; no FAQ-file error. `corepack pnpm --filter @petshop/storefront lint` blocked by existing `eslint-config-next/core-web-vitals` ESM resolution. `corepack pnpm --filter @petshop/storefront build` compiled successfully, then was blocked by that lint error and an unavailable backend during `/categories/[category]` static data collection. `git diff --check` passed; `common.json` JSON parsing passed. Direct `pnpm` is unavailable on `PATH`; Corepack invoked the workspace’s pinned pnpm.

**Manual/source validation:** Confirmed responsive mobile-first logical layout and long-text wrapping in source; Radix implementation confirms semantic button/ARIA/keyboard behavior and `forceMount` server markup; heading order is root-layout `main` → section `h2` → accordion `h3`; no inline/arbitrary colors, copied text, or unsupported claims. Live viewport, browser keyboard/focus, reduced-motion, hydration/console, and server-response checks could not run because the storefront requires a reachable Medusa backend, which is unavailable in this environment.

**Project rule compliance:** Applied i18next-only static text, lowest client boundary, existing `Container`/tokens and installed dependency, RTL/accessibility patterns, no API/query/payment changes, and scoped validation. Exceptions: validation runtime blockers above are pre-existing/environmental; no rule exception in implementation.

**Design refinement (2026-07-26):** Updated the FAQ to the default home-page container width and a responsive two-column composition: a primary-token introduction panel beside individually surfaced disclosure cards. This replaces the narrow single-card presentation without changing copy, placement, server rendering, or accordion semantics.

## Suggested Review Order

**Server composition and placement**

- Keeps discovery hydrated while inserting server FAQ before the final CTA.
  [`index.tsx:33`](../../apps/storefront/src/views/home/index.tsx#L33)

- Defines approved static items and the semantic server-rendered section.
  [`home-faq-section.tsx:6`](../../apps/storefront/src/views/home/sections/home-faq-section.tsx#L6)

**Interactive accessibility**

- Uses mounted Radix panels for keyboard-accessible, indexable single-open disclosures.
  [`home-faq-accordion.tsx:13`](../../apps/storefront/src/views/home/sections/home-faq-accordion.tsx#L13)

**Persian source content**

- Centralizes all visible FAQ wording in the existing common namespace.
  [`common.json:344`](../../apps/storefront/src/lib/i18n/locales/fa/common.json#L344)
