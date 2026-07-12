# Routing

Public main routes are `/`, `/cart`, `/categories`, `/categories/[category]`, `/products/[handle]`, and `/payment-result`. Account routes use a parallel `@login`/`@dashboard` layout: `/account`, `/account/profile`, `/account/addresses`, `/account/orders`, `/account/orders/details/[id]`, `/account/wallet`, and `/account/checkout`.

Route files import views through aliases (`@views/*`) and define metadata with server `t`. Checkout prefetches the customer and redirects to `/account?callbackUrl=/account/checkout` when absent. Account layout controls which parallel slot is shown.

Payment result query shapes:

- Online: `result_id`.
- Wallet order: `wallet_success` plus `order_id`.
- Top-up: a type/mode/payment_type/flow value matching wallet-top-up aliases plus a top-up ID alias.

Middleware currently performs no redirect or locale rewrite; it only excludes assets/API patterns. There is one supported language and no locale URL segment. `LocalizedClientLink` therefore should not be assumed to add a locale prefix without inspecting it.
