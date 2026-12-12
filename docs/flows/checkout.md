# Checkout

## Purpose and source of truth

`/account/checkout` prepares an authenticated Medusa cart, then branches to [online payment](online-payment.md) or [wallet checkout](wallet.md). Medusa cart state is authoritative; HTTP-only `_medusa_cart_id` only associates the browser.

## Preconditions

Owned nonempty cart, authenticated customer, saved address, shipping method, usable email, and positive payable Rial total.

## Happy path

1. Server Component prefetches the customer, redirects anonymous users, dehydrates React Query, and renders client checkout.
2. Client loads customer, cart, Iran region, and wallet; selected saved address is sent as shipping and billing with email.
3. Review supports debounced line updates/removal.
4. Payment retrieves the cart and attaches the first exactly zero-priced shipping option when none exists.
5. The selected method enters its independent completion flow.

## Failure and cache behavior

Address, shipping, and payment preparation MUST finish before redirect. Missing/completed/unusable carts clear cookie and cache tags; cart mutations invalidate `queryKeys.carts.all`. Errors and loading/empty states are localized. A stale debounced quantity update racing payment remains **Needs verification**.

## Cart prices after a catalog update

**Current behavior (Medusa 2.16, verified in source).** Adding a regular variant stores its calculated `unit_price` on the cart line. Admin variant updates modify catalog pricing, while `GET /store/carts/{id}` reads the persisted cart. Cart and checkout display that same cart. A fresh request or cache invalidation alone can return the same old price. The core cart-update workflow only forces repricing for a region or locale change. The SEP workflow derives its amount from the loaded cart total. Wallet checkout's existing refresh after stale credit-line removal omits `force_refresh`, so it does not reprice catalog lines. End-to-end reproduction is **Needs verification**.

Evidence: [cart route](../../apps/backend/src/api/store/carts/[id]/route.ts), [checkout review and submit](../../apps/storefront/src/views/checkout/components/two-step-checkout.tsx), [SEP admission](../../apps/backend/src/workflows/cart/start-fixture-sep.ts), [wallet completion](../../apps/backend/src/workflows/cart/complete-cart-with-store-credit.ts).

**Proposed policy.** Refresh open carts on entry to the cart page and when entering checkout review, after applying the selected address and preparing shipping. Before starting a new payment, compare the last quote displayed to the customer with a fresh server-calculated quote. A change to a line price or the payable total requires a new confirmation, for increases and decreases. If the Admin edit happens while the page is already open, the submit-time check catches it. Once an attempt is admitted, preserve its recorded amount and purchase snapshot through the existing completion/recovery flow.

| Priority | Task | Acceptance |
| --- | --- | --- |
| P0 | Reproduce and establish the baseline | Add an IRR variant, change its applicable price via Admin, then compare the contextual catalog price, fresh GET cart line/total and checkout display without changing quantity. Use a newly created cart as a control. Repeat with an increase and a decrease. |
| P0 | Add a guarded backend repricing workflow for open carts | Use Medusa `refreshCartItemsWorkflow` with `force_refresh: true`, then reload the authoritative cart after totals settle. Verify cart access, including the anonymous cart boundary, and serialize under the existing cart admission guard. Preserve custom-priced lines and evaluate price lists, quantity breaks, promotions, taxes, shipping and eligible credit using existing workflows. Return an explicit failure for an unavailable price. Completed carts and carts with an active attempt are ineligible for repricing. Expose a Store mutation with matching runtime schema and generated OpenAPI. |
| P0 | Enforce the reviewed quote at payment entry points | Bind a backend-generated quote revision to the cart ID, line IDs, unit prices, quantities, applicable totals and currency. Require the displayed revision on new submissions. Under the admission guard, reprice using the current checkout context, compare revisions, then admit the payment using that same snapshot. Apply this to SEP, wallet, and the legacy online provider when enabled. On mismatch, return a documented conflict with the refreshed cart and revision before creating a link/session or applying wallet credit. For active or completed attempts, follow the existing pending, recovery, or completed outcome without repricing. Keep wallet top-up independent. Verify lock ordering and payment-collection refresh/session invalidation under retries and concurrency. |
| P0 | Refresh cart/review and handle a changed quote in Storefront | Call the guarded mutation at the stated entry points and update the shared React Query cart data. Render line prices, totals and wallet eligibility from the refreshed cart. On conflict, stay on review, identify the changed amount in Persian/RTL, and wait for another click on the payment button with the new revision. After a successful cart edit, obtain and display a new quote before enabling payment. While a refresh or cart edit is pending, or if refreshing fails, disable payment and surface a retryable error for failures. Keep API comparisons in Rial and display in Toman. |
| P0 | Verify before release | Cover guest/authenticated carts, unrelated variant edits, custom prices, unavailable prices, promotions and price rules, wallet balance crossing the new total, and an Admin edit between review and submit. Test parallel submits, active SEP followed by an Admin edit and callback, and completed-cart retry. Assert zero new link/debit on mismatch, exact accepted Rial amount, and one order/capture/debit across retries as applicable. Use local fixtures and verify Persian cart/checkout behavior at mobile and desktop sizes. |

## Prohibited

- Completing from frontend state, bypassing backend ownership/validation, or merging payment flows.
- Assuming address location validation: checkout currently does not call `/store/locations/validate`.

Related: [shipping](shipping.md), [money](../money-and-currency.md), [React Query](../../apps/storefront/docs/data/data-fetching.md).
