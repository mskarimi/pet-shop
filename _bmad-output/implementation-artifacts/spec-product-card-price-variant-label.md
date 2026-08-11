---
title: 'Show the price-owning variant on Product Cards'
type: 'feature'
created: '2026-08-11'
status: 'done'
review_loop_iteration: 0
baseline_commit: '35819227e4db65c2b14bb6b87496472a62b02827'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/_bmad-output/project-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The reusable Storefront Product Card shows the lowest purchasable calculated price but gives no customer-facing indication of which variant owns it. This leaves multi-variant products ambiguous.

**Approach:** Preserve the existing Medusa calculated-price, availability, discount, currency, and Toman-formatting path, while retaining the selected variant with its price in one ordered selection operation. Render a localized secondary label only for real multi-variant products and only when the selected variant has meaningful customer-facing text.

## Boundaries & Constraints

**Always:** Work only in `apps/storefront`; retain exactly one price with no `از`, `تا`, or range wording; use each variant's existing `calculated_price` rather than raw `prices`; retain active region/price-list/promotion context and current stock/validity rules; count `product.variants` rather than valid prices; retain the first API-order variant on equal prices without sorting; keep static copy in `common.json`, RTL-safe, truncated, semantic, and visually secondary; preserve one-variant and no-price fallback appearances.

**Ask First:** Halt if current product-list fields do not provide a title or option values for the selected variant, or if a backend/API contract change becomes necessary.

**Never:** Change backend/CMS, pass a different product model through consumers, recreate Medusa pricing, expose IDs/SKU/default placeholder labels, change cart/availability behavior, or refactor unrelated Product Card UI.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Single variant | One valid variant | Existing single calculated price only | No label row |
| Distinct multi-variant prices | API-order variants with valid calculated prices | One lowest calculated price plus `مدل: {meaningful label}` for its owner | Ignore unpriced/unavailable candidates per current rules |
| Equal lowest prices | Two eligible variants share the amount | Price and first original API-order variant label | Do not sort |
| Invalid/no prices | Multi-variant product has some/all invalid price sets | Select valid eligible price if present; otherwise current out-of-stock fallback | No misleading label |
| Missing/default title | Selected variant title is empty or `Default variant` | Use non-empty option values in their returned order, or omit row | Never expose placeholders/technical text |
</frozen-after-approval>

## Code Map

- `apps/storefront/src/modules/common/components/product-card/index.tsx` -- active reusable Product Card used by home, category, and related-product views; receives the complete `HttpTypes.StoreProduct`.
- `apps/storefront/src/lib/util/get-product-price.ts` -- current calculated-price formatter, stock gate, and `{ variant, price }` lowest available selection.
- `apps/storefront/src/queries/home.ts`, `src/queries/category-products.ts`, `src/lib/data/products.ts`, `src/queries/products.ts` -- existing Store API list paths request `*variants.calculated_price` and variant data with region context; no added fields expected.
- `apps/storefront/src/lib/i18n/locales/fa/common.json` -- Persian `category.productCard` copy.

## Tasks & Acceptance

**Execution:**

- [x] `apps/storefront/src/lib/util/get-product-price.ts` -- replaced sort-based lowest-available selection with an order-preserving single pass that returns the paired existing calculated price and owning variant; added a narrow, typed customer-facing label formatter preferring a meaningful title and then ordered option values.
- [x] `apps/storefront/src/modules/common/components/product-card/index.tsx` -- derived the label from the already-selected paired variant and rendered a truncated secondary row beside the existing price block only when the real variant count exceeds one, price exists, and the label is meaningful.
- [x] `apps/storefront/src/lib/i18n/locales/fa/common.json` -- added the interpolated static `مدل` Product Card translation key.
- [x] Validation -- ran the available Storefront lint/build checks and `git diff --check`; no Storefront test runner or locally running catalog fixture was available for browser validation.

**Acceptance Criteria:**

- Given a multi-variant product, when the Product Card selects its current lowest eligible calculated price, then the displayed price and label originate from the same returned variant.
- Given equal eligible calculated prices, when the Product Card selects a price, then it uses the first matching Medusa API-order variant without mutation or sorting.
- Given fewer than two real variants, when the card renders, then its current price layout has no new label or placeholder.
- Given a missing/default title, when meaningful ordered option values exist, then the card uses them; otherwise it omits the label.
- Given sale pricing, region/price-list context, invalid prices, or no valid price, when the card renders, then the existing calculated-price/discount/fallback behavior remains unchanged and no label is detached from a price.

## Spec Change Log

## Design Notes

The card's current helper already owns the correct pairing: `{ variant, price }`. The minimal safe change is to preserve that boundary and eliminate its `.sort()` so ties cannot acquire a new ordering rule. Existing calculated-price validation presently treats amounts `<= 0` as invalid; this task retains that established behavior unless the project changes the central rule separately.

## Verification

**Commands:**

- `pnpm --filter @petshop/storefront lint` -- expected: no lint errors in the changed Storefront files.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**

- Inspect home showcase, category grid/list, and related-product consumers at a narrow viewport and desktop viewport with a long Persian label; the row must truncate without changing actions, price typography, or RTL order.
- Validate the matrix scenarios against representative Store API-shaped product data or the running UI where catalog fixtures are available.

## Project Rule Compliance

- Affected application: `apps/storefront` only; no backend or CMS contract changed.
- Instructions and guidance applied: `AGENTS.md`, `apps/storefront/AGENTS.md`, project context, pricing, i18n/RTL, responsive, accessibility, component, and testing guides.
- Applied decisions: retained the Store API's calculated-price response and centralized Rial-to-Toman formatter; kept price/variant selection together; used i18next for static Persian copy; retained the Card's existing semantic/link/action structure and `truncate` utility.
- Validation: `corepack pnpm --filter @petshop/storefront lint` and `build` passed with nine unrelated pre-existing warnings; `git diff --check` passed. No Storefront test runner or local catalog fixture was available for browser scenarios.
- Exceptions: browser-based mobile/desktop catalog verification remains unavailable locally; no code or API exception was taken.

## Suggested Review Order

**Price and variant ownership**

- Keep the calculated price paired with its first lowest eligible API-order variant.
  [`get-product-price.ts:121`](../../apps/storefront/src/lib/util/get-product-price.ts#L121)

- Generate safe customer-facing labels without placeholders, SKUs, or internal identifiers.
  [`get-product-price.ts:62`](../../apps/storefront/src/lib/util/get-product-price.ts#L62)

**Card presentation**

- Render the selected variant label only for priced, real multi-variant products.
  [`product-card/index.tsx:130`](../../apps/storefront/src/modules/common/components/product-card/index.tsx#L130)

- Keep secondary text truncated and directly beneath the existing one-price display.
  [`product-card/index.tsx:322`](../../apps/storefront/src/modules/common/components/product-card/index.tsx#L322)

**Localized copy**

- Keep the static Persian prefix in the shared translation resource.
  [`common.json:577`](../../apps/storefront/src/lib/i18n/locales/fa/common.json#L577)
