---
title: 'Refactor footer and redesign service highlights'
type: 'refactor'
created: '2026-07-25'
status: 'done'
review_loop_iteration: 0
baseline_commit: '0358dc5165eeb590b31a4669b728eda3af1fd58d'
context:
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/apps/storefront/docs/ui/i18n-and-rtl.md'
  - '{project-root}/apps/storefront/docs/ui/styling-and-responsive.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The footer template combines the service-promise strip, link collections, brand/contact information, and legal note in one file. The current service highlight cards use legacy UI tokens and do not match the refined card hierarchy of the recently redesigned category-discovery section.

**Approach:** Split the footer into small, presentational components within its existing template directory. Redesign the non-interactive service highlights as a cohesive, responsive assurance strip that uses the storefront’s card, muted, primary, border, typography, and radius tokens without changing footer content, routes, or translations.

## Boundaries & Constraints

**Always:** Preserve the existing localized Persian copy, hrefs, test IDs, placeholder semantics, server-rendered component boundary, RTL-safe logical layout, and desktop/mobile behavior. Use existing shared icons, Tailwind tokens, and accessibility conventions. Retain semantic headings and lists; decorative icons must remain hidden from assistive technology.

**Ask First:** Adding new footer links, changing placeholder destinations/contact information, introducing new copy/translations, new icons/assets/dependencies, or changing the global layout placement.

**Never:** Change APIs, React Query/data fetching, payments, account/cart behavior, or the unrelated worktree modifications. Do not add a client boundary, custom CSS file, or a new UI library.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Standard footer | Main layout renders at any supported viewport | Service promises, brand/contact, links, and legal note render with existing translation values and destinations | N/A |
| Narrow phone | Persian text wraps and highlights occupy one/two columns | Cards stay readable without horizontal overflow; links retain adequate tap targets | Responsive grid reflows without clipping |
| Wide desktop | Footer has sufficient horizontal space | Highlights display as a balanced four-item assurance strip and content preserves its established columns | N/A |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/app/(main)/layout.tsx` -- sole main-layout caller that renders the footer below route content.
- `apps/storefront/src/modules/layout/templates/footer/index.tsx` -- current footer composition and localized link/contact data owner.
- `apps/storefront/src/modules/layout/templates/footer/` -- target location for focused presentational footer subcomponents.
- `apps/storefront/src/views/home/sections/category-discovery.tsx` -- visual reference for card surfaces, primary accent, focus treatment, and responsive composition.
- `apps/storefront/src/lib/i18n/locales/fa/common.json` -- existing footer and service-highlight Persian strings; no changes expected.

## Tasks & Acceptance

**Execution:**

- [x] `apps/storefront/src/modules/layout/templates/footer/index.tsx` -- retain only data orchestration and footer composition; consume extracted pieces without changing public behavior.
- [x] `apps/storefront/src/modules/layout/templates/footer/footer-link-list.tsx` -- move typed footer link rendering, including existing test-ID and placeholder styling rules, into a dedicated presentational component.
- [x] `apps/storefront/src/modules/layout/templates/footer/service-highlights.tsx` -- encapsulate highlight data and render a modern, RTL-safe card strip based on category-discovery’s token hierarchy.
- [x] `apps/storefront/src/modules/layout/templates/footer/footer-brand-contact.tsx` -- move the logo, localized description, and contact card into a focused component.
- [x] `apps/storefront/src/modules/layout/templates/footer/footer-bottom-bar.tsx` -- move copyright and bottom-note rendering into the legal/footer-note component.

**Acceptance Criteria:**

- Given the main layout renders, when the footer is visible, then its links, contact placeholders, copyright year, and legal note match the pre-refactor content and destinations.
- Given a visitor views the assurance strip, when it renders on phone or desktop, then it is visually consistent with category-discovery’s muted/card/primary language and has no horizontal overflow.
- Given keyboard users navigate the footer, when they reach a link, then its existing focus-visible behavior and link semantics remain available.
- Given assistive technology reads the highlight cards, when it encounters their icons, then decorative icons do not add redundant labels.

## Spec Change Log

## Design Notes

The redesigned assurance strip should feel like a quiet service guarantee rather than four isolated legacy cards: one muted, rounded container at small sizes, with individually bounded content regions on desktop. Use a small primary-tinted icon tile, short title, and subdued supporting text; avoid gradients or visual noise. The category-discovery section is the visual baseline, not a component to import or alter.

## Verification

**Commands:**

- `pnpm --filter @petshop/storefront lint` -- expected: lint passes for all storefront code.
- `pnpm --filter @petshop/storefront exec tsc --noEmit` -- expected: TypeScript completes without errors attributable to this refactor.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**

- Render the main layout at a narrow phone width, `md`, `small`, and desktop widths; verify RTL wrapping, no overflow, visual hierarchy, and link focus states.

## Suggested Review Order

**Footer composition**

- Keeps the template as a small data-and-layout coordinator.
  [`index.tsx:12`](../../apps/storefront/src/modules/layout/templates/footer/index.tsx#L12)

- Isolates the responsive service-assurance visual treatment.
  [`service-highlights.tsx:36`](../../apps/storefront/src/modules/layout/templates/footer/service-highlights.tsx#L36)

**Focused footer content**

- Retains link, placeholder, test-ID, and focus behavior in one component.
  [`footer-link-list.tsx:20`](../../apps/storefront/src/modules/layout/templates/footer/footer-link-list.tsx#L20)

- Groups brand messaging and support contact presentation.
  [`footer-brand-contact.tsx:7`](../../apps/storefront/src/modules/layout/templates/footer/footer-brand-contact.tsx#L7)

- Encapsulates the localized copyright and closing note.
  [`footer-bottom-bar.tsx:4`](../../apps/storefront/src/modules/layout/templates/footer/footer-bottom-bar.tsx#L4)
