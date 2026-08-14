---
title: 'Fix shared Storefront Cart product-image contract'
type: 'bugfix'
created: '2026-08-14'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'bfc62e68aaa6104700e48a7a976d06bc5c800fe3'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/_bmad/custom/project-rule-enforcement.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The Header Cart dropdown, `/cart`, and checkout review all select product-image fallbacks from `item.variant?.product?.images`. The pinned Medusa Store Cart response instead exposes the direct `item.product` relation, and the current Cart/Checkout field strings do not request `item.product.images`. Consequently an image-missing line item has no usable image fallback in all three surfaces.

**Approach:** Establish one Cart line-item image selection contract, request the direct product image relation once in both Cart response field sets, and integrate the resolver in the three consumers without changing unrelated product-image architecture.

## Boundaries & Constraints

**Always:** Preserve existing line-item-thumbnail semantics when it is present; normalize all selected Commerce media through `normalizeCommerceMediaUrl`; retain the existing safe placeholder, image sizing, RTL layout, React Query ownership, same-origin `/media/commerce/*` routing, and Cart/Checkout mutation behavior. Use the Medusa 2.16 field syntax proven against the local Store API. Keep changes in Storefront and use no per-product browser requests.

**Ask First:** Stop for direction if the available Cart API cannot return direct product images with an explicit field relation, if determining snapshot-vs-current media policy requires a business decision not evidenced by current code, or if live browser verification would require customer authentication/data outside the controlled local Cart.

**Never:** Do not modify the backend, routing proxies, private MinIO configuration, checkout/payment behavior, or the pre-existing untracked `.playwright-cli/` files. Do not create a separate media normalizer, add dependencies/test infrastructure, fetch products one by one, expose private origins, or patch the three screens with duplicated fallback logic.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Snapshot image | Line item has a Commerce thumbnail | Use its normalized public URL consistently in all Cart UIs | Invalid/mismatched URL falls through |
| Current product fallback | Item thumbnail is absent; direct product has thumbnail or image | Use normalized direct-product media, with image-array fallback | No extra product request |
| Private legacy origin | Trusted legacy Commerce URL includes bucket/key | Emit canonical `/media/commerce/<key>` URL | Never pass the private legacy origin to `next/image` |
| No media | No usable line-item or product media | Render the existing placeholder and stable square frame | No empty image source/runtime error |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/lib/data/cart.ts` — authenticated current-Cart request fields used by Header and Cart page React Query.
- `apps/storefront/src/views/checkout/services/index.ts` — checkout Cart request fields used through step-two transitions.
- `apps/storefront/src/views/product/components/thumbnail.tsx` — shared generic image rendering and existing normalization/placeholder behavior; must remain generic.
- `apps/storefront/src/modules/layout/components/cart-dropdown/index.tsx`, `src/views/cart/components/cart-item.tsx`, `src/views/checkout/components/checkout-preview-item.tsx` — three consumers currently duplicate the invalid variant-product image relation.
- `apps/storefront/src/lib/media/public-url.ts` and `scripts/test-same-origin-routing.mjs` — established single media normalization implementation and dependency-free routing regression harness.

## Tasks & Acceptance

**Execution:**

- [x] `apps/storefront/src/lib/data/cart.ts` and `src/views/checkout/services/index.ts` — share or consistently derive Cart image fields that explicitly request `*items.product.images`, while retaining every existing required Cart/Checkout field.
- [x] `apps/storefront/src/views/cart/...` or a narrowly reusable Storefront helper — resolve an image candidate once from the real `StoreCartLineItem` shape: retain the line-item thumbnail first, then direct current-product media, normalize through the established normalizer, and return absence for the existing placeholder.
- [x] The three affected components — consume that resolver only; remove `item.variant?.product?.images` reliance while preserving their present square/container classes.
- [x] `apps/storefront/scripts/test-same-origin-routing.mjs`, `scripts/test-cart-line-item-image.mjs`, and `package.json` — cover thumbnail, direct product fallback, public normalization, absent media placeholder input, internal/trusted legacy media rewrite, and query field inclusion without adding unverified test tooling; expose the focused harness through a Storefront script.

**Acceptance Criteria:**

- Given a Cart line item without a thumbnail and a direct product image, when rendered in Header, Cart, or checkout review, then each selects the same normalized direct-product image.
- Given a valid line-item thumbnail, when rendered in each location, then it remains the selected image to preserve Cart snapshot semantics.
- Given no usable media, when the shared Thumbnail receives the resolver result, then it renders the existing placeholder without an empty `src` or a collapsed square container.
- Given a configured trusted private/legacy Commerce origin, when selected for a Cart item, then the browser-facing source is `/media/commerce/...`, not the internal origin.
- Given existing Cart quantity/remove/link operations, when the image contract changes, then their request, cache, and interaction behavior is unchanged.

## Spec Change Log

## Design Notes

The live Medusa 2.16 controlled-Cart comparison proved the relationship distinction: `*items.product` returns direct `product.thumbnail` but no `product.images`; adding `*items.product.images` returns the image array. The same response returns `variant.product` only as `{ id }`, so `item.variant?.product?.images` is not a reliable Store Cart relation. A valid local line-item thumbnail is currently a snapshot copy of product media, so the resolver retains it first; direct product media is the missing fallback.

## Verification

**Commands:**

- `pnpm --filter @petshop/storefront test:cart-image` and `node --experimental-strip-types apps/storefront/scripts/test-same-origin-routing.mjs` — expected: Cart image and existing media contract cases pass.
- `pnpm --filter @petshop/storefront lint` — expected: no Storefront lint errors.
- `pnpm --filter @petshop/storefront build` — expected: production build succeeds; acknowledge TypeScript errors are ignored by configuration.
- `git diff --check` — expected: no whitespace errors.

**Manual checks (if no CLI):**

- Controlled local Cart and browser-capable environment: verify Header dropdown, `/cart`, and checkout step two at mobile and desktop; inspect only image `src`, failed media requests, console, dimensions, and non-payment Cart operations.
- Verify a normal product/card image still resolves through the existing Thumbnail/normalizer path.
- Compare the `.playwright-cli/` manifest to the pre-task snapshot; it must be byte-for-byte unchanged.

## Suggested Review Order

**Shared Cart image contract**

- Resolves snapshot and direct-product candidates once, retaining placeholder-safe absence.
  [`line-item-image.ts:5`](../../apps/storefront/src/lib/cart/line-item-image.ts#L5)

- Requests the direct product image relation for every standard Cart fetch.
  [`cart-fields.ts:1`](../../apps/storefront/src/lib/data/cart-fields.ts#L1)

- Keeps checkout's richer request on the identical line-item media contract.
  [`index.ts:11`](../../apps/storefront/src/views/checkout/services/index.ts#L11)

**UI integration**

- Header Cart delegates source selection without changing its constrained square layout.
  [`index.tsx:83`](../../apps/storefront/src/modules/layout/components/cart-dropdown/index.tsx#L83)

- Cart page's full and preview variants share the same normalized image choice.
  [`cart-item.tsx:67`](../../apps/storefront/src/views/cart/components/cart-item.tsx#L67)

- Checkout review uses the same resolver while retaining its review-card geometry.
  [`checkout-preview-item.tsx:42`](../../apps/storefront/src/views/checkout/components/checkout-preview-item.tsx#L42)

**Regression coverage**

- Covers candidate priority, public normalization, field contracts, and all consumer integrations.
  [`test-cart-line-item-image.mjs:23`](../../apps/storefront/scripts/test-cart-line-item-image.mjs#L23)

- Exposes the focused regression harness through a documented Storefront command.
  [`package.json:16`](../../apps/storefront/package.json#L16)
