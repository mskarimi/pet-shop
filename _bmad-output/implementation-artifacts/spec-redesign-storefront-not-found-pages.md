---
title: 'Redesign storefront not-found pages'
type: 'feature'
created: '2026-07-24'
status: 'done'
review_loop_iteration: 0
baseline_commit: '253479e192eac3c0723d277da45c437c3e6d934f'
context:
  - '{project-root}/_bmad-output/project-context.md'
  - '{project-root}/apps/storefront/docs/platform/routing.md'
  - '{project-root}/apps/storefront/docs/ui/i18n-and-rtl.md'
  - '{project-root}/apps/storefront/docs/ui/styling-and-responsive.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The three App Router `not-found.tsx` boundaries use inconsistent, mostly legacy presentation and two expose English copy. They do not match the current pet-shop storefront's Persian/RTL empty-state design or preserve the cart route's specific recovery guidance.

**Approach:** Build one reusable server-safe not-found presentation using existing storefront primitives and localized copy, then configure the root, `(main)`, and cart boundaries with the appropriate metadata and route-context message.

## Boundaries & Constraints

**Always:** Preserve the existing three `not-found.tsx` boundaries, server-first rendering, route/layout behavior, root `dir="rtl"`, and the `Next.js` metadata contract. Reuse existing `Button`, `Heading`, `Container`, and `LocalizedClientLink` patterns; put all new static Persian copy in `common.json`; keep the home action a normal accessible link. Match established empty-state visual language and cover mobile through desktop without overlapping `(main)` mobile navigation.

**Ask First:** Adding an illustration asset, a dependency, a new design system primitive, a second recovery action, or changing navigation/layout/footer behavior.

**Never:** Add API/query/state behavior, construct URLs manually, add a client boundary for this static UI, remove the cart-specific cookie/recovery guidance, hardcode new user-facing copy, or change payment/cart state.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Unknown storefront URL | Root or `(main)` boundary renders | Persian branded 404 card with a visible, keyboard-accessible home link and localized 404 metadata | N/A |
| Invalid/inactive cart | Cart boundary renders | Same branded 404 visual language, with localized explanation that directs the customer to clear cookies and retry, plus home link | No destructive cookie action is performed |
| Narrow viewport | Width below `md` with `(main)` chrome | Readable, centered content and actionable link remain above mobile-nav clearance | No horizontal overflow or hidden action |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/app/not-found.tsx` -- root fallback and existing localized metadata.
- `apps/storefront/src/app/(main)/not-found.tsx` -- storefront-chrome fallback; currently legacy English copy.
- `apps/storefront/src/app/(main)/cart/not-found.tsx` -- cart-scoped fallback requiring recovery-specific explanation.
- `apps/storefront/src/components/ui/{button,container,heading}.tsx` -- current reusable action, layout, and typography primitives.
- `apps/storefront/src/modules/common/components/localized-client-link/index.tsx` -- canonical client-side storefront link wrapper.
- `apps/storefront/src/lib/i18n/locales/fa/common.json` -- sole verified Persian static-copy resource.
- `apps/storefront/src/views/cart/components/empty-cart-message.tsx` and `apps/storefront/src/views/orders/components/orders-empty-state.tsx` -- visual and responsive empty-state references.

## Tasks & Acceptance

**Execution:**
- [x] `apps/storefront/src/components/ui/not-found-state.tsx` -- added a server-safe reusable branded state that composes current primitives, accepts localized route-specific body copy, renders the pet-store motif and an accessible home action, and allows route wrappers to supply only semantic variation.
- [x] `apps/storefront/src/lib/i18n/locales/fa/common.json` -- expanded the `notFound` group with localized eyebrow/visual labels and cart-specific recovery text while retaining stable generic keys.
- [x] `apps/storefront/src/app/not-found.tsx`, `apps/storefront/src/app/(main)/not-found.tsx`, `apps/storefront/src/app/(main)/cart/not-found.tsx` -- replaced legacy markup and hardcoded metadata/copy with thin server wrappers around the shared state, preserving root versus cart message and using `t` for all metadata/copy.
- [x] `_bmad-output/implementation-artifacts/spec-redesign-storefront-not-found-pages.md` -- records implementation/review findings only if BMAD review changes the approved plan; no durable repository Markdown is needed because no reusable behavior or convention changed.

**Acceptance Criteria:**
- Given any unknown root or `(main)` path, when Next.js invokes its closest fallback, then the user sees the same branded Persian RTL 404 experience and can return home using a visible keyboard-focusable link.
- Given an invalid cart route, when its scoped fallback renders, then it shares the visual system but communicates the cart-specific cookie/retry recovery guidance without modifying browser state.
- Given the page at phone, `md`, `small`, and desktop widths, when the fallback is viewed within the relevant layout, then text remains legible, the action stays reachable above mobile navigation, and no horizontal overflow occurs.
- Given metadata is rendered for all three boundaries, when inspected, then title and description come from the server translation helper rather than English literals.
- Given the change is reviewed, when no durable architecture/contract/convention is introduced, then no canonical storefront Markdown is changed; the BMAD implementation spec remains the task record.

## Design Notes

The state should borrow the current empty-state hierarchy rather than recreating the older Medusa UI: a subtle, non-image pet motif; compact eyebrow; strong heading; muted, constrained description; and a rounded primary action. Keep the shared component static and configurable by text key/translated string so all route files stay thin and metadata stays server-owned. The cart variant is a content variation, not a separate design.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront lint` -- expected: storefront lint passes.
- `pnpm --filter @petshop/storefront build` -- expected: production route build completes; note that this project ignores TypeScript build errors.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**
- Exercise a root unknown URL, a `(main)` unknown URL, and an invalid cart path; verify their closest boundary, Persian metadata/copy, home-link destination, and cart-specific recovery text.
- Inspect 320px, below/at `md`, `small`, and desktop widths for RTL alignment, long Persian text, focus visibility, adequate target sizing, and `(main)` bottom-navigation clearance.
- Confirm that no loading/query/API/payment/cart mutation path changed and that the diff contains no unrelated documentation or generated files.

## Suggested Review Order

**Shared fallback experience**

- Centralizes the branded, server-rendered 404 layout while preserving semantic landmarks.
  [`not-found-state.tsx:12`](../../apps/storefront/src/components/ui/not-found-state.tsx#L12)

- Exposes the fallback state through the established shared UI barrel.
  [`index.ts:13`](../../apps/storefront/src/components/ui/index.ts#L13)

**Route context and localization**

- Keeps root fallback thin while retaining server-owned translated metadata.
  [`not-found.tsx:6`](../../apps/storefront/src/app/not-found.tsx#L6)

- Applies the shared generic fallback to product, category, and account route contexts.
  [`(main)/not-found.tsx:7`](../../apps/storefront/src/app/(main)/not-found.tsx#L7)

- Preserves cart-specific recovery guidance without changing cart/session behavior.
  [`cart/not-found.tsx:7`](../../apps/storefront/src/app/(main)/cart/not-found.tsx#L7)

- Supplies all new Persian 404 labels, recovery copy, and accurate metadata description.
  [`common.json:17`](../../apps/storefront/src/lib/i18n/locales/fa/common.json#L17)
