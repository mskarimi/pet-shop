---
title: 'Place Product Card variant metadata below its title'
type: 'feature'
created: '2026-08-11'
status: 'done'
review_loop_iteration: 0
baseline_commit: '998795433c60e727b28782d9326bdc4618b96d51'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/_bmad-output/project-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The reusable Persian Storefront Product Card currently presents the selected variant label below the price, and its label can omit option names. This makes the selected option less scannable and does not consistently express title and value together.

**Approach:** Reuse the card's existing selected lowest-priced variant and product option data to create compact, RTL-safe metadata directly beneath the product title. Preserve all product fetching, selection, pricing, discount, cart, image, and layout behavior outside that metadata placement.

## Boundaries & Constraints

**Always:** Render displayable selected options as one continuous text line in returned order using `عنوان: مقدار` and the Persian separator `، `; put that line immediately after the title; use existing secondary typography/color tokens and truncation; omit it entirely when no displayable data exists; preserve the existing semantic card/link/action structure and logical RTL DOM order.

**Ask First:** Stop if the current Store API-shaped product data cannot associate a selected option value with its customer-facing title without a contract, query, or backend change.

**Never:** Add an API request, alter React Query/service/backend behavior, change variant or lowest-price selection, change pricing/discount/cart/media behavior, introduce badges/chips/columns, hardcode colors, or modify Product Detail and unrelated Product Card UI.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| No displayable variant | No selected priced variant, one variant, or no meaningful metadata | No metadata node or empty gap appears below title | Preserve current price/fallback behavior |
| One option | Selected option title `وزن`, value `2 کیلوگرم` | One truncated secondary line: `وزن: 2 کیلوگرم` directly under title | Long text must not overflow |
| Multiple options | Returned ordered options for weight and flavor | One truncated continuous line: `وزن: 2 کیلوگرم، طعم: مرغ` | Preserve source order and readable separator |
| Missing option title | Option title unavailable but meaningful variant/title/value fallback exists | Retain meaningful existing fallback without technical placeholders | Omit unusable metadata |
</frozen-after-approval>

## Code Map

- `apps/storefront/src/modules/common/components/product-card/index.tsx` -- shared client Product Card used by category, home, and related-product views; currently derives the selected label and renders it after price.
- `apps/storefront/src/lib/util/get-product-price.ts` -- existing calculated-price/availability selection and customer-facing variant label helper.
- `apps/storefront/src/lib/i18n/locales/fa/common.json` -- contains the old generic `مدل` wrapper; assess removal only if it becomes unused.
- `apps/storefront/src/views/category/components/category-product-grid.tsx`, `src/views/home/sections/product-showcase.tsx`, `src/views/product/sections/related-products-section.tsx` -- representative shared-card responsive consumers to preserve.

## Tasks & Acceptance

**Execution:**
- [x] `apps/storefront/src/lib/util/get-product-price.ts` -- extended the existing label formatter to reuse selected variant option values and their associated product option titles, yielding sanitized `title: value` pairs joined by `، ` with meaningful fallback only when needed.
- [x] `apps/storefront/src/modules/common/components/product-card/index.tsx` -- supplied already-present product metadata to the formatter, moved the existing truncated secondary text immediately below `h3`, and removed its former price-block rendering without changing surrounding card behavior.
- [x] `apps/storefront/src/lib/i18n/locales/fa/common.json` -- removed the obsolete wrapper because no remaining caller requires it; no static copy was added because the display is wholly API data.

**Acceptance Criteria:**
- Given a selected multi-variant product, when its card renders, then every available option title and selected value appear together on one metadata line beneath the product title.
- Given multiple available options, when the card renders, then pairs retain their returned order and use `، ` between them.
- Given a long option title/value, when the card is narrow, then metadata truncates within the card and price, discount, image, and action layouts remain unchanged.
- Given no displayable metadata, when the card renders, then no blank metadata row is reserved.

## Spec Change Log

## Design Notes

The current card already identifies the price-owning variant via `getLowestAvailableVariant`. The formatter should accept the product's existing option collection solely to resolve `option_id` to title; it must not fetch or select another variant. A single text node under the title avoids RTL flex-order and separated-label/value issues.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront lint` -- expected: no lint errors.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**
- Inspect no-option, one-option, multiple-option, and long-value cards at a narrow mobile viewport (about 375px), tablet (about 768px), and desktop (at least 1024px), including category, home, and related-product contexts where available.
- Confirm the title precedes metadata, metadata precedes price/discount, and RTL text remains visually continuous.

## Project Rule Compliance

- Affected application and scope: `apps/storefront` only; the shared Product Card and its existing display helper.
- Instructions and documentation reviewed: root and Storefront `AGENTS.md`; project context; Storefront docs index; component, i18n/RTL, styling/responsive, accessibility, and definition-of-done guides.
- Applied constraints: no request/service/query changes; existing `text-ui-fg-muted`, text sizing, truncation, and logical RTL text are retained; no new static copy or design primitive is introduced.
- Required validation: Storefront lint, `git diff --check`, manual responsive/RTL/empty/long-text verification, and the mandatory Storefront code-review workflow.
- Exceptions: none planned.

## Suggested Review Order

**Card presentation**

- Reuses the selected price-owning variant and places metadata directly beneath its title.
  [`product-card/index.tsx:136`](../../apps/storefront/src/modules/common/components/product-card/index.tsx#L136)

- Keeps variant metadata compact, secondary, and safely truncated before the unchanged price block.
  [`product-card/index.tsx:317`](../../apps/storefront/src/modules/common/components/product-card/index.tsx#L317)

**Variant metadata formatting**

- Resolves option names from already-loaded data and preserves Persian option order.
  [`get-product-price.ts:77`](../../apps/storefront/src/lib/util/get-product-price.ts#L77)

- Retains meaningful value-only metadata when incomplete data lacks an option title.
  [`get-product-price.ts:88`](../../apps/storefront/src/lib/util/get-product-price.ts#L88)

**Supporting cleanup**

- Removes the now-unused generic variant-label translation wrapper.
  [`common.json:578`](../../apps/storefront/src/lib/i18n/locales/fa/common.json#L578)
