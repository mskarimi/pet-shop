---
title: 'Add official Enamad trust seal to the Storefront footer'
type: 'feature'
created: '2026-08-11'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'f155860800386baf361996e3e57e73f8b25bf127'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/apps/storefront/docs/ui/accessibility.md'
  - '{project-root}/apps/storefront/docs/ui/i18n-and-rtl.md'
  - '{project-root}/apps/storefront/docs/ui/styling-and-responsive.md'
  - '{project-root}/apps/storefront/docs/quality/testing.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The shared Storefront footer does not display the shop's official Enamad trust seal, preventing visitors from reaching the official verification page from a consistent footer location.

**Approach:** Add one semantic, accessible Enamad anchor and official remote logo beneath the existing brand/contact card in the canonical server-rendered footer. Preserve the existing RTL grid and responsive spacing, and use intrinsic dimensions plus bounded Tailwind sizing.

## Boundaries & Constraints

**Always:** Keep changes in `apps/storefront`; retain the current Server Component boundary and public main-layout placement; use the exact supplied verification and logo URLs; use a native image with meaningful localized Persian alt text; use `target="_blank"`, `rel="noopener"`, and `referrerPolicy="origin"` on the anchor and `referrerPolicy="origin"` on the image; reserve explicit dimensions; use visible focus and responsive max-size classes; preserve RTL and prevent overflow.

**Ask First:** Any footer redesign, a second footer placement, an alternate verification provider, a downloaded/self-hosted logo, a new dependency or test framework, or a Client Component conversion.

**Never:** Modify the backend, CMS, application routing, payment behavior, global image configuration, or unrelated footer content; add JavaScript click handling, `noreferrer`, `nofollow`, or the non-standard `code` image attribute.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Shared public footer | Any route under `(main)` renders the footer | Exactly one visible Enamad seal appears below the brand/contact content and opens the exact verification URL in a new tab | N/A |
| Narrow to wide viewport | 320px, mobile, tablet, and desktop widths | The seal retains its 100×110 intrinsic ratio, stays within its 100px × 110px maximum, and neither overflows nor changes the footer grid | Existing responsive flex/grid wrapping preserves content |
| Remote logo unavailable | Enamad returns an error or cannot load | Reserved dimensions keep the footer stable; the keyboard-focusable link and Persian accessible name remain available; other footer links work | Browser exposes the image alt text without client retry or layout failure |

</frozen-after-approval>

## Active Implementation Constraints

- Affected application: `apps/storefront` only; root and Storefront `AGENTS.md` require a smallest scoped, RTL-safe component change, existing patterns, lint, and `git diff --check`.
- Documentation reviewed: component, accessibility, RTL, responsive, server/client-boundary, and testing guides; static copy belongs in `common.json`, manual responsive/a11y review is required, and no component-test framework exists.
- Architecture and local patterns: `src/app/(main)/layout.tsx` is the sole `Footer` caller; `templates/footer/index.tsx` is server-rendered; `FooterBrandContact` owns the brand-side column; existing footer links use Tailwind `focus-visible` ring styles.
- Implementation constraints: native `<img>` avoids configuring `next/image` for Enamad's dynamic `logo.aspx` source and eliminates optimizer compatibility risk; no client state is needed. Direct Enamad fetch attempts returned 400/403 in this environment, so the 100×110 ratio follows the supplied official integration's common rendered dimensions and is constrained without distortion.
- Validation: run Storefront lint and `git diff --check`; build is relevant to rendering but does not type-check due the known config; manually inspect target widths and a failed-image state in a real browser if the local server can be started.

## Code Map

- `apps/storefront/src/app/(main)/layout.tsx` -- sole reusable-footer caller on public main-layout routes.
- `apps/storefront/src/modules/layout/templates/footer/index.tsx` -- server-rendered footer composition and responsive grid.
- `apps/storefront/src/modules/layout/templates/footer/footer-brand-contact.tsx` -- appropriate brand/trust placement and existing focus styling reference.
- `apps/storefront/src/lib/i18n/locales/fa/common.json` -- localized footer copy owner.
- `apps/storefront/next.config.js` -- global Next image optimization is disabled; do not broaden remote configuration for this external dynamic asset.

## Tasks & Acceptance

**Execution:**

- [x] `apps/storefront/src/lib/i18n/locales/fa/common.json` -- add the meaningful Persian Enamad alternative text under the existing footer translation group.
- [x] `apps/storefront/src/modules/layout/templates/footer/footer-brand-contact.tsx` -- render one native Enamad image wrapped by the exact semantic external anchor below the contact card, with the specified security/referrer attributes, explicit `width={100}` and `height={110}`, `object-contain`, bounded max dimensions, `shrink-0`, pointer affordance, and existing visible focus-ring convention.

**Acceptance Criteria:**

- Given a public `(main)` route renders, when its shared footer is visible, then it contains exactly one Enamad anchor below the brand/contact card without creating another footer or altering the service-highlight/link grid.
- Given a visitor follows the seal, when it opens, then the exact official verification URL opens in a new tab with `rel="noopener"` and origin referrer policy, without a JavaScript click handler.
- Given the logo renders or fails remotely, when footer layout is measured, then its explicit 100×110 intrinsic space and Tailwind 100px × 110px maxima avoid distortion, overflow, and collapse while preserving an accessible Persian name and keyboard-visible focus.

## Spec Change Log

## Design Notes

The dynamic ASPX logo is intentionally a native image. Although the project uses `next/image` for known local/Strapi media, its remote-image setup is unnecessary for a trust seal whose host has rejected direct inspection in this environment. A native image preserves Enamad's direct request and `referrerPolicy="origin"` without adding a remote-host policy or an optimizer intermediary.

## Verification

**Commands:**

- `pnpm --filter @petshop/storefront lint` -- expected: no lint errors.
- `pnpm --filter @petshop/storefront build` -- expected: production build succeeds; acknowledge that TypeScript build errors are configured to be ignored.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**

- Inspect the shared footer at 320px, 390px, 768px, and 1280px; confirm RTL alignment, no horizontal overflow/overlap, one undistorted bounded seal, readable nearby content, and its focus-visible ring.
- Inspect one home, category, product, and blog/content route to confirm the inherited `(main)` footer placement; test keyboard activation and a blocked-image request to confirm the surrounding layout stays stable.

## Suggested Review Order

- The server-rendered brand column adds one bounded semantic trust-seal link.
  [`footer-brand-contact.tsx:46`](../../apps/storefront/src/modules/layout/templates/footer/footer-brand-contact.tsx#L46)

- The localized alternative text keeps the linked trust indicator meaningful when the remote image fails.
  [`common.json:430`](../../apps/storefront/src/lib/i18n/locales/fa/common.json#L430)
