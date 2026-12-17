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

Address, shipping, and payment preparation MUST finish before redirect. Missing/completed/unusable carts clear cookie and cache tags; cart mutations invalidate `queryKeys.carts.all`. Errors and loading/empty states are localized. Serialization and late-response guards for debounced quantity edits and payment submission are verified under `CHECKOUT-QUOTE-08` below.

## Cart prices after a catalog update

**Ordinary cart reads vs guarded repricing:** `GET /store/carts/{id}` re-exports Medusa's native read and returns persisted cart line prices without forcing catalog repricing; adding a regular variant stores its calculated `unit_price`, so Admin price edits leave `GET` reads stale until repriced. `POST /store/carts/{id}/refresh-pricing` serializes under `withCartAdmission` (`checkout-admission:{cart_id}`), enforces `assertCartAccess` (guest/non-account carts allowed within the publishable key's sales channels; account-owned carts reject anonymous with `401 cart_owner_auth_required`, wrong owner with `403`, and wrong channel with `404`), rejects completed carts (`409 cart_completed`) and active checkout admissions (`409`), preserves `is_custom_price` lines, verifies published product and price availability (`400 price_unavailable`), runs `refreshCartItemsWorkflow` with `force_refresh: true`, computes deterministic SHA-256 `quote_revision` (`cqv1_...` over cart ID, currency, region, totals, promotions, credit lines, shipping methods, and sorted line IDs/variants/quantities/unit prices/totals/adjustments/tax lines), deletes stale open-cart payment sessions whenever the revision changes (including equal-total shifts), and returns `200` `{ cart, quote_revision, price_changed }` with `Cache-Control: no-store`.

**Storefront refresh entry points:**
- **`/cart` entry:** `CartView` calls `refreshCartPricing` once per non-empty cart on entry using `DEFAULT_CART_FIELDS`, writes `queryKeys.carts.current`, and invalidates `queryKeys.carts.checkout`. Checkout requires a signed-in customer and a successful response for the current cart. A failed refresh offers a localized Retry and `price_changed` shows a localized notice. Completed, owner-auth-required, or unusable-cart errors clear the active cart cookie/cache.
- **`/account/checkout` review:** Entering review applies the selected address/email, retrieves the cart with `CHECKOUT_CART_FIELDS`, ensures the zero-priced shipping method, and runs `refreshCartPricing` with `CHECKOUT_CART_FIELDS`. Debounced quantity updates and line removals invalidate the accepted quote, persist the mutation, and request a fresh quote. Review accepts a quote only when `validateCheckoutQuote` verifies a non-empty `quote_revision`, matching cart, all six `CHECKOUT_LINE_ITEM_PRICING_FIELDS`, and no removed lines; payment stays disabled while pending, editing, or failed (Retry saves pending quantity drafts before refreshing). API comparisons remain integer Rial (`irr`); UI displays Toman.

**Server-side quote comparison before payment:**

| Entry point | Active / completed carts | New payment submission under `withCartAdmission` |
| --- | --- | --- |
| SEP (`POST /store/carts/{cart_id}/sep-payment`) | Returns persisted pending/ready/completed outcome without repricing; preserves recorded amount and snapshot through callback/reconciliation | Requires `quote_revision` (`400 quote_revision_required`), reprices under the lock, and returns `409 cart_price_changed` on mismatch before SEP amount-range checks, reservation, session creation, or link issuance |
| Wallet checkout (`POST /store/carts/{cart_id}/complete-with-store-credit`) | Completed carts return persisted outcome idempotently without repricing; active checkouts return `409` | Requires `quote_revision`, reprices under the lock before taking the wallet lock or debiting store credit, and returns `409 cart_price_changed` with zero admission/debit on mismatch; if stale `store-credit` lines are removed under the wallet lock, runs `refreshCartItemsWorkflow` (`force_refresh: true`), re-checks `computeCartQuoteRevision`, and releases with `409` on drift |
| Legacy mock Jibimo when enabled (`POST /store/payment-collections/{id}/payment-sessions`, `pp_jibimo_jibimo`) | Rejects completed carts (`409 cart_completed`) when `resolveMedusaPaymentProviderMode() !== "disabled"` | Guarded by `guardCartMutation` (`withCartAdmission`), enforces `assertCartAccess`, requires `data.quote_revision`, reprices under the lock (deleting stale sessions on change), and returns `409 cart_price_changed` with `CONFLICT_CART_FIELDS` (six checkout line-item pricing fields and `*items.product.images`) before session creation |
| Wallet top-up (`POST /store/wallet/top-up/initiate`) | Independent of cart checkout | Does not use cart repricing or `quote_revision` |

**HTTP `409` recovery:** SEP, wallet checkout, and legacy mock Jibimo map `409 cart_price_changed` (`{ type: "conflict", code: "cart_price_changed", message, cart, quote_revision, previous_total, current_total, currency_code }`, `Cache-Control: no-store`) to `quote_changed`, stay on review, and never auto-resubmit. `resolveCheckoutQuoteConflict` validates the conflict cart and `quote_revision` (refreshing once with `CHECKOUT_CART_FIELDS` if incomplete), discards superseded or prior-session recoveries, and publishes a valid refreshed cart to both `queryKeys.carts.current` and `queryKeys.carts.checkout`. Invalid or failed recovery returns a localized Retry state. If the recovery refresh reports that the active cart was cleared, checkout also clears the cart query cache. Review updates line prices, totals, and SEP/wallet eligibility, displays a localized Persian/RTL alert naming the previous/current Toman amounts (or stating line prices changed with the same total), and requires an explicit second click on the payment button with the new `quote_revision`.

**Needs verification:**
- Live SEP gateway (`SEP_PROVIDER_MODE=real`) end-to-end repricing and payment (repricing suites run against the fixture SEP provider; real Jibimo IPG validation remains gated by `SEP-01` in [online payment](online-payment.md)).

**Evidence:**
- Implementation: [cart route](../../apps/backend/src/api/store/carts/[id]/route.ts) · [refresh-pricing route](../../apps/backend/src/api/store/carts/[id]/refresh-pricing/route.ts) · [repricing workflow](../../apps/backend/src/workflows/cart/refresh-open-cart-pricing.ts) · [cart quote](../../apps/backend/src/workflows/cart/cart-quote.ts) · [SEP admission](../../apps/backend/src/workflows/cart/start-fixture-sep.ts) · [wallet completion](../../apps/backend/src/workflows/cart/complete-cart-with-store-credit.ts) · [payment-sessions route](../../apps/backend/src/api/store/payment-collections/[id]/payment-sessions/route.ts) · [cart view](../../apps/storefront/src/views/cart/index.tsx) · [checkout review](../../apps/storefront/src/views/checkout/components/two-step-checkout.tsx) · [conflict recovery](../../apps/storefront/src/views/checkout/utils/quote-conflict.ts) · [payment actions](../../apps/storefront/src/lib/data/payment.ts) · [wallet actions](../../apps/storefront/src/lib/data/wallet.ts).
- Tests: [cart quote unit tests](../../apps/backend/src/workflows/cart/__tests__/cart-quote.unit.spec.ts) · [cart repricing HTTP integration](../../apps/backend/integration-tests/http/cart-repricing.spec.ts) (includes `CHECKOUT-WALLET-01` stale `store-credit` repricing/release) · [legacy Jibimo repricing integration](../../apps/backend/integration-tests/http/cart-repricing-jibimo.spec.ts) (includes `CHECKOUT-BROWSER-02` browser `409` recovery) · [cart repricing browser suite](../../apps/backend/integration-tests/http/cart-repricing-browser.spec.ts) (includes `CHECKOUT-BROWSER-01` guest `/cart` repricing and `CHECKOUT-QUOTE-08` SEP late-quote/drift verification) · [checkout line-item pricing tests](../../apps/storefront/scripts/test-checkout-line-item-pricing.mjs) (includes `CHECKOUT-QUOTE-07` `409` cache-clearing/session guards) · [checkout browser script](../../apps/storefront/scripts/test-account-checkout-browser.mjs) (includes `CHECKOUT-QUOTE-08` and `home-to-cart` storefront browser regressions).

### Homepage to cart checkout

**Root cause:** With a warm `queryKeys.carts.current` cache on client-side navigation from `/` to `/cart`, React Strict Mode replays `CartView`'s mount effect after `refreshPricing.mutateAsync` starts. Unsubscribing during the simulated unmount detaches the `MutationObserver`, leaving `refreshPricing.isPending` stuck `true` and the checkout button disabled even after `refresh-pricing` resolves.

- [x] Reproduce the disabled checkout after adding a homepage product and opening the cart from the header.
- [x] Keep the homepage hero's stacking context isolated so it cannot cover the header cart menu. [Hero styles](../../apps/storefront/src/views/home/sections/hero-section.module.css)
- [x] Track checkout readiness in [Cart view](../../apps/storefront/src/views/cart/index.tsx) from the latest pricing request for the active cart (`refreshRequestRef` + `isCurrentRequest`), ignoring superseded results while reusing `useRefreshCartPricingMutation` and cache updates.
- [x] Cover authenticated navigation without a page reload, pending/failed/retry states, and guest disabled checkout in [checkout browser script](../../apps/storefront/scripts/test-account-checkout-browser.mjs).

**Acceptance:** Checkout stays disabled while pricing is pending, on failure, or for guests; authenticated `/` → `/cart` navigation enables `/account/checkout` after repricing succeeds without a full reload; localized Retry and `price_changed` notice are preserved and superseded results are ignored.

**Browser test entry point:** `node apps/storefront/scripts/test-account-checkout-browser.mjs home-to-cart` (set `PLAYWRIGHT_MODULE` if Playwright is outside storefront `node_modules`).

### Checkout quote validation follow-up

Checkout accepts a revision only with the complete cart from the same response. Review totals and payment eligibility stay bound to that snapshot while independent cart queries update. Incomplete responses leave payment disabled and Retry requests a new quote. [Checkout review](../../apps/storefront/src/views/checkout/components/two-step-checkout.tsx) · [Conflict recovery](../../apps/storefront/src/views/checkout/utils/quote-conflict.ts)

| Task | Acceptance |
| --- | --- |
| CHECKOUT-QUOTE-01 · Validate one quote snapshot | Reuse one validation rule for the initial review refresh, refresh after cart edits, Retry, and payment conflict recovery. Accept a nonempty `quote_revision` only with the cart from the same response and all six checkout line-item pricing fields. Publish the cart and accepted revision together. Discard superseded requests and responses from a prior session before either cache or checkout state is updated. |
| CHECKOUT-QUOTE-02 · Handle incomplete responses | Clear the accepted revision and keep payment disabled when the refresh fails or returns incomplete pricing fields. Show a localized retryable error. Retry the pricing refresh with `CHECKOUT_CART_FIELDS` so the cart and revision come from one response. Apply the same rule after a `409` and require explicit confirmation before resubmission. |
| CHECKOUT-QUOTE-03 · Verify regressions | Simulate HTTP `200` with a revision and a missing pricing field, then confirm that payment stays disabled and Retry appears. Return a complete quote on Retry and verify the displayed amounts and submitted revision match that response. Cover incomplete `409` recovery and out-of-order or prior-session responses that cannot replace the accepted quote or overwrite the checkout cache. |
| CHECKOUT-QUOTE-04 · Retry failed quantity edits | When saving a quantity fails, preserve the latest requested quantity and keep payment disabled. Retry the failed edit before refreshing pricing. Keep the retryable error on repeated failure. After the edit succeeds, clear its draft, display the saved quantity and repriced amounts, and enable payment only after accepting the complete quote. Test an update failure followed by a successful Retry, and verify that a late response for an older quantity cannot replace the latest edit. |
| CHECKOUT-QUOTE-05 · Coordinate line removal and quantity edits | With two items in the cart, delay removal of one line and attempt to change its quantity. Prevent new quantity edits for that line while removal is pending. On success, discard its draft and ignore late results for that line. Retry must never send a quantity update for the removed line. Preserve edits to other lines and require a complete refreshed quote before enabling payment. On removal failure, retain the line, restore its controls, and keep applicable quantity edits retryable. Cover delayed success, delayed failure, and a quantity response arriving after removal. |
| CHECKOUT-QUOTE-06 · Reject removed lines before publishing a quote | For the active cart, validate the entire refreshed quote before writing to either the regular or checkout cart cache or accepting its revision. After successful removal, reject any response that still contains the removed line, even with HTTP `200` and complete pricing fields. Keep payment disabled and show the localized Retry state. Verify that neither cache resurrects the line and that a complete Retry response without the line supplies both the displayed cart and the submitted revision. Preserve guards for superseded requests and prior sessions. |

### Checkout verification and documentation follow-up

| Task | Acceptance |
| --- | --- |
| CHECKOUT-IMAGE-01 · Verify the checkout image field contract | Update the [cart image test](../../apps/storefront/scripts/test-cart-line-item-image.mjs) to check the effective `CHECKOUT_CART_FIELDS` used by checkout. Assert that it includes the shared cart line-item fields and requests `*items.product.images`. The test must pass with the current field definitions and fail if the image projection is removed from checkout. Run `pnpm --filter @petshop/storefront test:cart-image`. |
| CHECKOUT-DOC-01 · Align the repricing guide with the implementation | Verify the current cart and checkout refresh entry points, the backend quote comparison, and the explicit reconfirmation after HTTP `409` against code and existing tests. Update [Cart prices after a catalog update](#cart-prices-after-a-catalog-update) to describe verified behavior as implemented. Preserve the distinction between ordinary cart reads and forced repricing under the admission guard. Keep only genuinely unverified scenarios marked `Needs verification` and link to the relevant implementation and test evidence. |
| CHECKOUT-QUOTE-07 · Verify cache clearing after a conflict | Verified in [checkout line-item pricing tests](../../apps/storefront/scripts/test-checkout-line-item-pricing.mjs): incomplete `409` + `cleared: true` clears `queryKeys.carts.current` to `null`, removes `queryKeys.carts.checkout`, publishes no revision, and discards cleared recoveries after session epoch change. |
| CHECKOUT-QUOTE-08 · Verify a late quantity response during payment | Verified in [checkout browser script](../../apps/storefront/scripts/test-account-checkout-browser.mjs) (`checkout` / `checkout-quote-08`), [cart repricing browser suite](../../apps/backend/integration-tests/http/cart-repricing-browser.spec.ts) (`CHECKOUT-QUOTE-08`), and [checkout line-item pricing tests](../../apps/storefront/scripts/test-checkout-line-item-pricing.mjs): Checkout saves quantities via direct client HTTP (`POST /store/carts/{id}/line-items/{line_id}`). Its save guard prevents overlapping quantity saves. The checkout UI and payment handler block payment while a quantity edit is unresolved or a complete quote is pending. Next.js `AppRouterActionQueue` serializes the separate Server Actions used for pricing refresh and payment submission. Concurrently in the browser, releasing a held superseded `refresh-pricing` Server Action response while a newer `POST /line-items/{line_id}` save is in flight neither overwrites `queryKeys.carts.current` / `queryKeys.carts.checkout`, clears the newer draft, nor enables payment; after the latest save and complete quote settle, a single click submits the displayed `quote_revision` once, and SEP `409` drift creates `0` admissions, payment sessions, gateway links, or orders before a 2nd explicit click (wallet `409` zero-debit protection is verified separately in `Scenario 2b` and `CHECKOUT-WALLET-01`). |
| CHECKOUT-BROWSER-01 · Verify guest cart repricing | Verified in [cart repricing browser suite](../../apps/backend/integration-tests/http/cart-repricing-browser.spec.ts): guest `/cart` refresh preserves cart cookie and quantities, updates Toman prices, preserves `/account?callbackUrl=/cart` sign-in flow, checks RTL at `1280×900` and `390×844`, and recovers after failed refresh via Retry. |
| CHECKOUT-BROWSER-02 · Verify legacy mock Jibimo conflict recovery | Verified in [legacy Jibimo repricing integration](../../apps/backend/integration-tests/http/cart-repricing-jibimo.spec.ts): taxed (`10%`) + discounted (`20%`) `qty > 1` cart returns `409` on 1st submit, shows refreshed pre-tax Toman amounts and Persian alert with `0` payment sessions, and sends the displayed `quote_revision` on 2nd explicit click to create `1` mock session. |
| CHECKOUT-WALLET-01 · Verify stale credit-line repricing | Verified in [cart repricing HTTP integration](../../apps/backend/integration-tests/http/cart-repricing.spec.ts): seeded `store-credit` line is deleted, pricing refreshes, revision drift returns `409` with released admission and `0` debit/order, and confirmed revision completes once for the exact Rial amount. |
| SEP-01 · Verify live SEP repricing and payment | **Pending explicit approval.** Complete the merchant-approved evidence and controlled verification in [online payment](online-payment.md). Verify that a changed quote requires reconfirmation before link creation, then confirm the accepted Rial amount and callback/reconciliation outcome for the approved test attempt. |

## Prohibited

- Completing from frontend state, bypassing backend ownership/validation, or merging payment flows.
- Assuming address location validation: checkout currently does not call `/store/locations/validate`.

Related: [shipping](shipping.md), [money](../money-and-currency.md), [React Query](../../apps/storefront/docs/data/data-fetching.md).

## Wallet payment submission feedback

The review step suppresses the generic disabled-payment notice while a payment submission is in flight (`isPlacingOrder`) so the wallet button's `checkout.paymentMethod.walletSubmitting` label (**در حال پرداخت کامل سفارش با کیف پول...**) is the sole submission progress text. [Checkout review](../../apps/storefront/src/views/checkout/components/checkout-review-step.tsx) · [Checkout browser script](../../apps/storefront/scripts/test-account-checkout-browser.mjs)

| Task | Status | Acceptance criteria |
| --- | --- | --- |
| CHECKOUT-WALLET-02 | Closed | While a wallet payment submission is pending, hide the address and free-shipping preparation message. Use the existing localized button label `checkout.paymentMethod.walletSubmitting` (**در حال پرداخت کامل سفارش با کیف پول...**) as the only submission progress text. Keep the submit button disabled and preserve existing validation and payment error feedback. In isolated Chrome, hold the wallet submission pending, verify the label and absence of the preparation message, and verify that an error response restores the existing error and retry behavior. |

**Verification:** All `CHECKOUT-WALLET-02` acceptance criteria verified with synthetic fixtures in isolated Chrome (no unverified criteria):
- `node apps/storefront/scripts/test-account-checkout-browser.mjs checkout` (with `PLAYWRIGHT_MODULE` pointing to local Playwright): passed all 8 scenarios, including `CHECKOUT-WALLET-02`, `CHECKOUT-QUOTE-08`, and removed-line checkout regressions.
- `node apps/storefront/scripts/test-checkout-line-item-pricing.mjs`: passed 17/17 tests.
- `pnpm --filter @petshop/storefront lint`: passed (0 errors).
- `git diff --check`: passed (no output).

**Production release.** Storefront release `ed1d2bc` includes the fix from `2d8b9ca`. The running image `pet-shop-storefront:source-ed1d2bce46a7` reported healthy.

**Closure evidence.** The isolated Chrome scenario held the wallet checkout request pending and verified that the disabled button displayed the wallet submission label while the address and free-shipping preparation message stayed hidden. A synthetic HTTP 400 response cleared the loading state and displayed the error. One explicit retry sent exactly one additional request. The deployment check was read-only. Payment submission behavior was verified in isolation.
