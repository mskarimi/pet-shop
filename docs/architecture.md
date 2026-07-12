# Repository architecture

The workspace list is `apps/**` except `apps/backend/.medusa/**`. The root uses pnpm `10.11.1`, Node `>=20`, and Turbo tasks from `turbo.json`. There is no root `tsconfig.json`.

## Applications

- `apps/storefront`: Next.js App Router UI. Route files in `apps/storefront/src/app` remain thin and compose feature views in `apps/storefront/src/views`; shared UI is in `apps/storefront/src/components/ui` and older Medusa-derived pieces in `apps/storefront/src/modules`. Read the [storefront architecture](../apps/storefront/docs/architecture/overview.md) and [documentation index](../apps/storefront/docs/README.md).
- `apps/backend`: Medusa 2.16.0. Core commerce data stays in Medusa modules; project modules, routes, and workflows extend it. Read [backend architecture](../apps/backend/docs/architecture/overview.md).
- `apps/cms`: Strapi workspace. It was inventoried for workspace command accuracy but is outside the requested storefront/backend guidance.

## Sources of truth

- Cart and active-cart lifecycle: Medusa cart; browser association is the HTTP-only `_medusa_cart_id` cookie managed by `apps/storefront/src/lib/data/cookies.ts`.
- Order/payment/fulfillment: Medusa order, payment, and fulfillment modules. Storefront status labels are derived views, not authoritative state.
- Wallet balance and transactions: loyalty plugin `store_credit` module. `GET /store/customers/me/wallet` computes balances with `retrieveAccountStats`.
- Wallet top-up attempt: custom `wallet_top_up` model; credited balance remains the store-credit account.
- Payment-result lookup: custom `payment_result` model, used to expose a sanitized gateway result.
- Cancellation audit: custom `order_cancellation` model; order cancellation and store-credit transaction remain the business effects.
- Shipping options/fulfillments: Medusa fulfillment data. Initial seed configures manual fulfillment; checkout currently chooses a zero-priced option.

No application links or subscribers are implemented beyond placeholder README files in `apps/backend/src/links` and `apps/backend/src/subscribers`.
