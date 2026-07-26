---
title: 'Redesign storefront return and shipping information pages'
type: 'feature'
created: '2026-07-26'
status: 'done'
route: 'plan-code-review'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/_bmad-output/project-context.md'
---

# Return and shipping information pages

## Intent

Create two server-rendered Persian RTL information pages that make return requests and shipping behavior understandable without promising behavior the storefront does not implement.

## Active Implementation Constraints

- `AGENTS.md`: inspect actual checkout, cancellation, refund, fulfillment, routes, and OpenAPI before static policy copy; retain existing monetary/pipeline boundaries.
- `apps/storefront/AGENTS.md`: use `common.json`, Server Components, existing components/tokens, logical RTL layout, and storefront lint/build/type validation.
- `apps/storefront/.codex/skills/{next-best-practices,react-best-practices,typescript-best-practices,code-review}`: thin server routes with metadata; no client state/fetching; typed shared presentation; mandatory diff review.
- `_bmad/custom/project-rule-enforcement.md`: reviewed instructions, local pattern evidence, scoped implementation, and completion evidence are required.

## Capability and policy inventory

| Statement | Source of truth | Status | Final decision |
|---|---|---|---|
| Return eligibility depends on condition, reason, and approval | Task-approved return content | Verified | Publish neutrally. |
| Used products are normally ineligible; defects may be reviewed | Task-approved return content | Verified | Publish with no automatic acceptance. |
| Request uses order number, reason, and possibly images | Task-approved return content | Verified | Publish as the corrected four-step process. |
| Inspection may lead to exchange, resend, or refund | Task-approved return content | Verified | Publish as possible outcomes governed by review, inventory, and reason. |
| Return payment always returns to original payment method | No matching return workflow; cancellation workflow contradicts it | Unverified | Exclude. State that the approved method is communicated after review. |
| Eligible cancellation is pre-fulfillment only and credit goes to wallet | `docs/flows/order-cancellation.md`, cancellation workflow, OpenAPI | Verified | Publish with request/eligibility language and wallet outcome. |
| Active method is free shipping across Iran | `initial-data-seed.ts`, checkout service, shipping flow | Verified current configuration | Publish as a single method, noting the displayed active configuration can govern checkout. |
| Customers choose among shipping methods | Checkout service automatically attaches the first zero-priced eligible option | Contradicted | Explain address-dependent display/attachment; do not claim a picker. |
| Carrier, tracking code, live tracking, delivery timing | No provider/tracking/subscriber integration | Unverified | Exclude; direct to account order status and support only where data exists. |

## Verified shipping configuration

| Method | Coverage | Price | Availability conditions | Estimated delivery information | Tracking support | Source of truth |
|---|---|---|---|---|---|---|
| ارسال رایگان | Iran country service zone | Fixed zero-price option for the Iran region | Checkout requires a saved address, then automatically attaches the first eligible zero-priced option during payment preparation; it does not render a method picker or shipping total | Not implemented or documented | No carrier/live tracking integration; account displays order/fulfillment status only | `apps/backend/src/migration-scripts/initial-data-seed.ts`; `apps/storefront/src/views/checkout/services/index.ts`; `docs/flows/shipping.md`; order detail UI |

## Design and information architecture

- Shared `PolicyPage` presentation in `views/policies`: breadcrumb, calm token-based hero, semantic sections, ordered process, grouped notes, and related-page CTA.
- Return route: summary → eligibility/restrictions → request steps → inspection/outcomes → refund/cancellation → damage/cost → related shipping page.
- Shipping route: summary → active method → how it is determined → checkout steps → cost/time guidance → address/tracking → parcel issues → related return page.
- No support CTA: no verified customer support route exists.

## Tasks and acceptance

- [x] Add `/returned` and `/shipping` server routes with unique metadata.
- [x] Add shared policy-page view and typed, translated data for both pages.
- [x] Link the existing footer placeholders to the two actual routes without changing other footer navigation.
- [x] Keep static copy in `common.json`; do not alter checkout, fulfillment, refunds, or wallet behavior.
- [x] Validate TypeScript, lint, build, diff whitespace, responsive/RTL/accessibility source and browser behavior where available.

## Test plan

Given either route, its server HTML has one `h1`, logical `h2`/`h3`, ordered steps, list semantics, token contrast, focusable links, and no client fetch. Given widths 320/375/768/1024/1280/1440, cards stack or grid without overflow. Given policy copy review, it contains the corrected sentence `شماره سفارش و علت درخواست را اعلام کنید`, no carrier/timeline/guarantee claim, and no copied reference wording.

## Implementation and completion record

**Workflow and agents:** BMAD discovery/specification, UX/architecture planning, quick-dev implementation, project-rule enforcement, and code-review workflow. Review layers: Blind Hunter, Edge Case Hunter, and Acceptance Auditor.

**Current state and sources:** No existing return/shipping routes existed; footer had disabled placeholders. Inspected root/storefront instructions, project context, architecture, current home FAQ artifact, routes/layout/footer, shared UI, i18n, OpenAPI, checkout/fulfillment services, order detail/cancellation UI, backend seed, cancellation workflow, and payment/wallet/shipping flow docs. The external reference pages were reviewed only for general customer-concern ordering; no wording, policy, visual, or operational detail was reused.

**Verified behavior:** Seed creates one Iran-wide `ارسال رایگان` manual fulfillment option at `0`; checkout automatically attaches it after address validation during payment preparation. No delivery estimate, carrier, tracking code, or live tracking is implemented. Eligible owned cancellation is pre-fulfillment and credits store credit/wallet; it does not refund the gateway. General return/refund orchestration is not implemented as an API workflow, so original-method/refund-time promises were excluded.

**Final IA and design:** Both pages use breadcrumb → branded hero → review context → two content cards → ordered process → four explanatory cards → cross-page CTA. Return covers eligibility, request, inspection outcomes, neutral refund wording, pre-fulfillment cancellation, transport damage, and cost review. Shipping covers the one current option, automatic eligibility/attachment, address data, process, neutral time guidance, account status, and delivery issues. Shared `PolicyPage` reuses `Container`, tokens, existing icon package, logical RTL layout, and focus styles. It is server-only; no client component, React Query, API call, or backend change was added.

**Accessibility and SEO:** Semantic `article`, named breadcrumb `nav`, sections, one `h1`, ordered process lists, unordered conditions, decorative icons, clear text alongside color, keyboard-focusable internal links, and visible focus rings. Responsive live checks at 320, 375, 768, 1024, 1280, and 1440 found no horizontal overflow; mobile bottom navigation remains clear. Unique static metadata is set for both routes; no unsupported schema was added.

**Translations and files:** Added `metadata.returnPolicy`, `metadata.shippingMethods`, `pages.returnPolicy.*`, `pages.shippingMethods.*`; activated the existing footer labels by removing their TODO wording. Created `src/app/(main)/{returned,shipping}/page.tsx`, `src/views/policies/{index,return-policy-page,shipping-methods-page}.tsx`, and this artifact. Modified `common.json` and the footer template. Existing Home FAQ changes were preserved and not modified.

**Review disposition:** Fixed a missing breadcrumb key, stale footer TODO labels, cancellation wording that was broader than pre-fulfillment behavior, claims that checkout displays shipping method/cost, and unsupported category-specific return restrictions. Dismissed the static configuration-change concern because the copy explicitly describes the current seed-backed configuration; the page has no approved dynamic policy source. Dismissed the zero-option failure-path concern because the page describes eligibility/attachment without promising checkout completion.

**Validation:** `corepack pnpm --filter @petshop/storefront build` compiled and generated static policy routes successfully; it reports the pre-existing ESLint module-resolution failure afterward. Required `tsc --noEmit` stops on existing TS6 `target`/`baseUrl` deprecations; the `--ignoreDeprecations 6.0` retry reports only existing layout CSS, product price/query, and OTP typing errors, none in changed policy files. Required lint stops on existing `eslint-config-next/core-web-vitals` ESM resolution. `common.json` parsed successfully; Prettier ran on changed code; `git diff --check` passed. Live Next development checks confirmed exact Persian metadata, `dir=rtl`, exactly one `h1`, zero horizontal overflow at the stated widths, related links, footer links, Tab focus, and zero page console errors.

**Route revision (2026-07-26):** Final routes are `/returned` and `/shipping`, after removing the requested `/page` segment. Updated both cross-links and the active footer links; no content, metadata, server/client boundary, or commerce behavior changed.

**Pre-existing limitations:** The footer still contains unrelated support-contact TODO content and unsupported promotional highlights; those were not used as policy sources or changed. Lint/type failures are workspace/tooling issues described above. There is no valid customer support route, so no support CTA was published.

## Project Rule Compliance

- Instruction files reviewed: `AGENTS.md`, `apps/storefront/AGENTS.md`.
- Rules applied: i18next-only static Persian content; server-first thin routes; existing tokens/components; verified checkout/payment/cancellation behavior; scoped footer update; no dependency/backend/configuration change.
- Validation performed: build, TypeScript attempts, lint attempt, JSON parse, Prettier, diff hygiene, and local browser responsive/accessibility checks as recorded above.
- Exceptions: no implementation-rule exception. Existing tooling failures and absent support route are documented limitations.

**Final BMAD status:** done.
