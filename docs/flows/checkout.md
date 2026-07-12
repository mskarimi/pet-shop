# Checkout

## Purpose and source of truth

`/account/checkout` prepares an authenticated Medusa cart, then branches to [online payment](online-payment.md) or [wallet checkout](wallet.md). Medusa cart state is authoritative; HTTP-only `_medusa_cart_id` only associates the browser.

## Preconditions

Owned nonempty cart, authenticated customer, saved address, shipping method, usable email, and positive payable Rial total.

## Happy path

1. Server Component prefetches the customer, redirects anonymous users, dehydrates React Query, and renders client checkout.
2. Client loads customer, cart, Iran region, and wallet; selected saved address is sent as shipping and billing with email.
3. Review supports debounced line updates/removal.
4. Payment reapplies address, retrieves the cart, and attaches the first exactly zero-priced shipping option when none exists.
5. The selected method enters its independent completion flow.

## Failure and cache behavior

Address, shipping, and payment preparation MUST finish before redirect. Missing/completed/unusable carts clear cookie and cache tags; cart mutations invalidate `queryKeys.carts.all`. Errors and loading/empty states are localized. A stale debounced quantity update racing payment remains **Needs verification**.

## Prohibited

- Completing from frontend state, bypassing backend ownership/validation, or merging payment flows.
- Assuming address location validation: checkout currently does not call `/store/locations/validate`.

Related: [shipping](shipping.md), [money](../money-and-currency.md), [React Query](../../apps/storefront/docs/data/data-fetching.md).
