---
title: 'Fix shared Storefront Cart variant-option display contract'
type: 'bugfix'
created: '2026-08-14'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'cafeeb13f4df2da8fc016cdfa64dec085c1d9afa'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/_bmad/custom/project-rule-enforcement.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Header Cart, `/cart`, and checkout review all use the shared `LineItemOptions`, which renders only `variant.title`. The standard Cart field contract requests `*items.variant` but does not request the selected option values or their option relation, so customer-facing option title/value pairs cannot be rendered.

**Approach:** Extend the one shared Cart line-item field contract with the Medusa 2.16 nested option relation, normalize selected option title/value pairs once in the shared line-item component/helper, and retain a conservative legacy fallback only when structured data is genuinely unavailable.

## Boundaries & Constraints

**Always:** Preserve `cafeeb1` Cart image fields and shared image resolver; use no N+1 requests; preserve Medusa response order; render merchant data as `title: value`; omit malformed/default-only data; use semantic RTL-safe compact markup; retain React Query and Checkout ownership. Create a new commit only; leave `.playwright-cli/` byte-for-byte untouched.

**Ask First:** Stop if the tested Cart API cannot provide the option relation through a shared fields query, if a legacy variant-title fallback requires a product policy not evidenced by Cart data, or if real checkout verification requires production credentials/payment.

**Never:** Do not parse or split `variant.title`; do not hardcode three screen-specific traversals; do not change backend/payment flows, fields unrelated to Cart data, media routing, or the `cafeeb1` commit; do not use production SMS/payment or push.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| One option | option title `وزن`, value `2kg` | `وزن: 2kg` | N/A |
| Multiple options | Color/Black, Size/Large in API order | both pairs in that order | N/A |
| Default/no options | absent/empty option array | no variant container or technical title | N/A |
| Structured plus title | generic `variant.title` and valid options | options win; title is not duplicated | N/A |
| Partial legacy data | missing option/title or empty value | omit invalid rows; optional meaningful safe fallback only if proven | never render `undefined`, empty separators, or crash |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/lib/data/cart-fields.ts` — standard line-item fields shared by current Cart and Checkout.
- `apps/storefront/src/lib/data/cart.ts` / `src/queries/cart-options.ts` — Header and Cart page retrieval through the established React Query contract.
- `apps/storefront/src/views/checkout/services/index.ts` — richer Checkout request built from the shared line-item contract.
- `apps/storefront/src/modules/common/components/line-item-options/index.tsx` — all three UI surfaces' shared display point; currently renders `variant?.title` and accepts an object-valued DOM attribute.
- `apps/storefront/src/modules/layout/components/cart-dropdown/index.tsx`, `src/views/cart/components/cart-item.tsx`, `src/views/checkout/components/checkout-preview-item.tsx` — integrations that must remain consumers of the shared contract.
- `apps/storefront/scripts/test-cart-line-item-image.mjs` / `package.json` — established dependency-free focused Cart regression harness to extend or parallel.

## Tasks & Acceptance

**Execution:**

- [x] `apps/storefront/src/lib/data/cart-fields.ts` — request `*items.variant.options` and `*items.variant.options.option` once, alongside all existing image fields.
- [x] `apps/storefront/src/modules/common/components/line-item-options/` — add the smallest typed resolver/view model and use it for semantic option-pair rendering; remove object-valued `data-value`, expose stable strings only when test hooks need them.
- [x] `apps/storefront/scripts/test-cart-line-item-options.mjs` and `package.json` — cover every matrix case, shared query fields, and evidence that Header/Cart/Checkout share the component without adding test infrastructure.
- [x] affected integrations — only adjust props/markup when necessary; retain layout, image resolver, and Cart actions.

**Acceptance Criteria:**

- Given a controlled Cart response with selected structured options, when each of Header Cart, `/cart`, and checkout review renders it, then each has identical ordered `option title: selected value` semantics.
- Given a default/internal or malformed variant, when the component receives it, then no technical label, broken attribute, blank separator, or runtime error is emitted.
- Given Cart and Checkout retrieval, when inspecting their fields, then both include nested selected-option title and value relations while retaining `*items.product.images`.
- Given existing Cart image, quantity, remove, totals, and checkout review behavior, when the option contract changes, then those paths remain unchanged.

## Spec Change Log

## Design Notes

Local Store Cart API evidence (`cart_01M00VHQ5A7E744T0W8MK8GDG2`) on pinned Medusa 2.16: `*items.variant` yielded `{ id, title: "وزن" }`; adding `*items.variant.options,*items.variant.options.option` yielded `options: [{ id, value: "2kg", option_id, option: { id, title: "وزن" } }]`. Types corroborate this: `StoreProductVariant.options` is `StoreProductOptionValue[] | null`, whose `value` is selected data and optional `option.title` is its product-option label. The existing response order is authoritative.

## Verification

**Commands:**

- `pnpm --filter @petshop/storefront test:cart-options` and `pnpm --filter @petshop/storefront test:cart-image` — expected: resolver/query/integration regressions pass.
- relevant existing media-routing harness — expected: no image routing regression.
- `pnpm --filter @petshop/storefront lint` — expected: no lint errors.
- explicit `tsc --noEmit` using the Storefront config — expected: no TypeScript errors; build is known to ignore them.
- `pnpm --filter @petshop/storefront build` and `git diff --check` — expected: production build and whitespace check pass.

**Manual checks:**

- With the local controlled Cart and local dev OTP only, inspect Header popover, `/cart` desktop/mobile, and checkout review desktop/mobile. Verify ordered option pairs, no generic/default duplicate, unchanged image source, narrow wrapping, quantity/remove/totals; do not place an order or initiate payment.
- Snapshot `.playwright-cli/` before and after; do not modify, stage, commit, ignore, or clean it.

## Suggested Review Order

**Shared option contract**

- Resolve only complete structured product-option pairs, preserving Medusa array order.
  [`utils.ts:8`](../../apps/storefront/src/modules/common/components/line-item-options/utils.ts#L8)

- Render semantic compact rows or nothing; generic variant titles never leak through.
  [`index.tsx:9`](../../apps/storefront/src/modules/common/components/line-item-options/index.tsx#L9)

**Data availability**

- Request selected values and owning option titles once for every Cart retrieval.
  [`cart-fields.ts:1`](../../apps/storefront/src/lib/data/cart-fields.ts#L1)

- Checkout inherits the exact Cart line-item contract rather than redefining it.
  [`index.ts:11`](../../apps/storefront/src/views/checkout/services/index.ts#L11)

- Preserve the existing shared order-item consumer after replacing variant-title rendering.
  [`orders.ts:4`](../../apps/storefront/src/lib/api/services/orders.ts#L4)

**Regression coverage**

- Cover structured precedence, malformed data, query fields, and all consumer wiring.
  [`test-cart-line-item-options.mjs:12`](../../apps/storefront/scripts/test-cart-line-item-options.mjs#L12)
